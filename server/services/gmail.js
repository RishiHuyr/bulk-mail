import { google } from 'googleapis';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { decryptSecret, encryptSecret, generateOpaqueToken, sha256 } from '../utils/crypto.js';
import { buildMimeMessage } from '../utils/email.js';
import { emitUserEvent } from './events.js';

export function createOAuthClient() {
  return new google.auth.OAuth2(
    config.google.clientId,
    config.google.clientSecret,
    config.google.redirectUri,
  );
}

export function classifyGmailError(err) {
  const status = Number(err?.code || err?.response?.status || err?.status || 0);
  const apiErrors = err?.response?.data?.error?.errors || err?.errors || [];
  const reasons = apiErrors.map((e) => String(e?.reason || '').toLowerCase());
  const rawMessage =
    err?.response?.data?.error?.message ||
    err?.response?.data?.error_description ||
    err?.message ||
    'Unknown Gmail API error';
  const msg = String(rawMessage).toLowerCase();

  // Authentication / revoked token / missing gmail.send scope
  if (
    status === 401 ||
    msg.includes('invalid_grant') ||
    msg.includes('token has been expired or revoked') ||
    msg.includes('invalid credentials') ||
    msg.includes('insufficient authentication scopes') ||
    msg.includes('insufficient_scope') ||
    msg.includes('insufficient permission') ||
    reasons.includes('autherror') ||
    reasons.includes('insufficientpermissions')
  ) {
    const missingScope =
      msg.includes('scope') || msg.includes('permission') || reasons.includes('insufficientpermissions');
    return {
      kind: 'auth',
      retryable: false,
      pauseCampaign: true,
      message: missingScope
        ? 'Missing Gmail send permission. Click Reconnect in Settings and check the box for "Send email on your behalf".'
        : 'Gmail authorization expired or was revoked. Reconnect your account in Settings.',
    };
  }

  // Quota / daily sending limit / rate limit exceeded -> pause entire campaign safely
  if (
    status === 429 ||
    reasons.some((r) =>
      ['userratelimitexceeded', 'ratelimitexceeded', 'quotaexceeded', 'dailylimitexceeded'].includes(r),
    ) ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('daily user sending') ||
    msg.includes('limit exceeded') ||
    msg.includes('too many requests')
  ) {
    const retryAfterHeader = err?.response?.headers?.['retry-after'];
    const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : null;
    return {
      kind: 'quota',
      retryable: true,
      pauseCampaign: true,
      retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : null,
      message: `Gmail sending quota or rate limit reached: ${rawMessage}`,
    };
  }

  // Temporary server / network error -> safe retry with exponential backoff
  const netCode = String(err?.code || '').toUpperCase();
  if (
    [500, 502, 503, 504].includes(status) ||
    reasons.some((r) => ['backenderror', 'internalerror'].includes(r)) ||
    ['ETIMEDOUT', 'ECONNRESET', 'ECONNABORTED', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE'].includes(netCode) ||
    msg.includes('timeout') ||
    msg.includes('temporarily unavailable')
  ) {
    return {
      kind: 'temporary',
      retryable: true,
      pauseCampaign: false,
      message: `Temporary Gmail API error: ${rawMessage}`,
    };
  }

  // Hard bounce / invalid recipient indicators
  if (
    msg.includes('recipient address rejected') ||
    msg.includes('invalid to header') ||
    msg.includes('user unknown') ||
    msg.includes('does not exist') ||
    msg.includes('mailbox unavailable')
  ) {
    return {
      kind: 'bounce',
      retryable: false,
      pauseCampaign: false,
      message: rawMessage,
    };
  }

  return {
    kind: 'permanent',
    retryable: false,
    pauseCampaign: false,
    message: rawMessage,
  };
}

export async function generateAuthUrlForUser(userId) {
  if (!config.google.configured) {
    const err = new Error(
      'Google OAuth credentials are not configured on the server. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.',
    );
    err.status = 400;
    err.code = 'OAUTH_NOT_CONFIGURED';
    throw err;
  }

  // Clean up expired states
  await db.run('DELETE FROM oauth_states WHERE expires_at < $1', [new Date().toISOString()]);

  const state = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  await db.run(
    'INSERT INTO oauth_states (user_id, state_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, sha256(state), expiresAt],
  );

  const client = createOAuthClient();
  const url = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: config.google.scopes,
    state,
    include_granted_scopes: true,
  });

  return url;
}

export async function handleOAuthCallback({ code, state }) {
  if (!config.google.configured) {
    throw new Error('Google OAuth credentials are not configured.');
  }
  if (!code || !state) {
    throw new Error('Missing OAuth authorization code or state parameter.');
  }

  const stateRecord = await db.get(
    'SELECT id, user_id, expires_at FROM oauth_states WHERE state_hash = $1',
    [sha256(state)],
  );
  if (!stateRecord) {
    throw new Error('Invalid or expired OAuth state parameter. Please try connecting again.');
  }
  await db.run('DELETE FROM oauth_states WHERE id = $1', [stateRecord.id]);

  if (new Date(stateRecord.expires_at).getTime() < Date.now()) {
    throw new Error('OAuth session expired. Please try connecting again.');
  }

  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: 'v2', auth: client });
  const { data: profile } = await oauth2.userinfo.get();
  if (!profile?.email) {
    throw new Error('Could not retrieve email address from Google account.');
  }

  const existing = await db.get(
    'SELECT refresh_token_enc FROM gmail_connections WHERE user_id = $1',
    [stateRecord.user_id],
  );

  const accessTokenEnc = tokens.access_token ? encryptSecret(tokens.access_token) : null;
  const refreshTokenEnc = tokens.refresh_token
    ? encryptSecret(tokens.refresh_token)
    : existing?.refresh_token_enc || null;
  const tokenExpiry = tokens.expiry_date ? new Date(tokens.expiry_date).toISOString() : null;
  const now = new Date().toISOString();

  const grantedScope = String(tokens.scope || '');
  const hasSendScope = grantedScope.includes('https://www.googleapis.com/auth/gmail.send');
  const scopeError = hasSendScope
    ? null
    : 'Gmail send permission was not granted. Click Reconnect and check the box for "Send email on your behalf".';

  await db.run(
    `INSERT INTO gmail_connections (
       user_id, email, name, picture, access_token_enc, refresh_token_enc,
       token_expiry, scope, needs_reconnect, last_error, connected_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
     ON CONFLICT (user_id) DO UPDATE SET
       email = EXCLUDED.email,
       name = EXCLUDED.name,
       picture = EXCLUDED.picture,
       access_token_enc = EXCLUDED.access_token_enc,
       refresh_token_enc = COALESCE(EXCLUDED.refresh_token_enc, gmail_connections.refresh_token_enc),
       token_expiry = EXCLUDED.token_expiry,
       scope = EXCLUDED.scope,
       needs_reconnect = EXCLUDED.needs_reconnect,
       last_error = EXCLUDED.last_error,
       updated_at = EXCLUDED.updated_at`,
    [
      stateRecord.user_id,
      profile.email.toLowerCase(),
      profile.name || '',
      profile.picture || '',
      accessTokenEnc,
      refreshTokenEnc,
      tokenExpiry,
      grantedScope,
      !hasSendScope,
      scopeError,
      now,
    ],
  );

  emitUserEvent(stateRecord.user_id, 'gmail:updated', {
    connected: true,
    email: profile.email,
    needsReconnect: !hasSendScope,
  });

  if (!hasSendScope) {
    throw new Error(scopeError);
  }
  return { userId: stateRecord.user_id, email: profile.email };
}

export async function getSentTodayCount(userId) {
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const row = await db.get(
    `SELECT COUNT(*) AS count
     FROM campaign_recipients r
     INNER JOIN campaigns c ON c.id = r.campaign_id
     WHERE c.user_id = $1 AND r.status = 'sent' AND r.sent_at >= $2`,
    [userId, startOfDay.toISOString()],
  );
  return Number(row?.count || 0);
}

export async function getGmailStatus(userId) {
  const conn = await db.get(
    `SELECT email, name, picture, token_expiry, scope, needs_reconnect, last_error, connected_at
     FROM gmail_connections WHERE user_id = $1`,
    [userId],
  );
  const settings = await db.get(
    'SELECT default_daily_limit FROM user_settings WHERE user_id = $1',
    [userId],
  );
  const sentToday = await getSentTodayCount(userId);
  const dailyLimit = Number(settings?.default_daily_limit || config.queue.defaultDailyLimit);

  const hasSendScope = conn
    ? String(conn.scope || '').includes('https://www.googleapis.com/auth/gmail.send')
    : false;
  const needsReconnect = Boolean(conn && (conn.needs_reconnect || !hasSendScope));
  const lastError =
    conn?.last_error ||
    (conn && !hasSendScope
      ? 'Gmail send permission was not granted. Click Reconnect and check the box for "Send email on your behalf".'
      : null);

  return {
    configured: config.google.configured,
    redirectUri: config.google.redirectUri,
    connected: Boolean(conn),
    hasSendScope,
    email: conn?.email || null,
    name: conn?.name || null,
    picture: conn?.picture || null,
    tokenExpiry: conn?.token_expiry || null,
    scope: conn?.scope || null,
    needsReconnect,
    lastError,
    connectedAt: conn?.connected_at || null,
    sentToday,
    dailyLimit,
  };
}

export async function getAuthenticatedGmailClient(userId) {
  if (!config.google.configured) {
    const err = new Error('Google OAuth 2.0 credentials are not configured on the server.');
    err.status = 400;
    err.code = 'OAUTH_NOT_CONFIGURED';
    throw err;
  }

  const conn = await db.get('SELECT * FROM gmail_connections WHERE user_id = $1', [userId]);
  if (!conn) {
    const err = new Error('No Gmail account connected. Connect Gmail in Settings first.');
    err.status = 400;
    err.code = 'GMAIL_NOT_CONNECTED';
    throw err;
  }

  const client = createOAuthClient();
  const credentials = {};
  if (conn.access_token_enc) credentials.access_token = decryptSecret(conn.access_token_enc);
  if (conn.refresh_token_enc) credentials.refresh_token = decryptSecret(conn.refresh_token_enc);
  if (conn.token_expiry) credentials.expiry_date = new Date(conn.token_expiry).getTime();

  client.setCredentials(credentials);

  // Persist refreshed tokens securely whenever googleapis refreshes them
  client.on('tokens', async (newTokens) => {
    try {
      const updates = [];
      const params = [];
      let idx = 1;
      if (newTokens.access_token) {
        updates.push(`access_token_enc = $${idx++}`);
        params.push(encryptSecret(newTokens.access_token));
      }
      if (newTokens.refresh_token) {
        updates.push(`refresh_token_enc = $${idx++}`);
        params.push(encryptSecret(newTokens.refresh_token));
      }
      if (newTokens.expiry_date) {
        updates.push(`token_expiry = $${idx++}`);
        params.push(new Date(newTokens.expiry_date).toISOString());
      }
      if (updates.length > 0) {
        updates.push(`needs_reconnect = $${idx++}`);
        params.push(false);
        updates.push(`updated_at = $${idx++}`);
        params.push(new Date().toISOString());
        params.push(userId);
        await db.run(
          `UPDATE gmail_connections SET ${updates.join(', ')} WHERE user_id = $${idx}`,
          params,
        );
      }
    } catch {
      // Do not crash send flow on background token cache write
    }
  });

  const gmail = google.gmail({ version: 'v1', auth: client });
  return { gmail, connection: conn, oauthClient: client };
}

export async function sendSingleGmailMessage({
  userId,
  fromName,
  toEmail,
  subject,
  html,
  text,
  messageId,
  unsubscribeUrl,
}) {
  const { gmail, connection } = await getAuthenticatedGmailClient(userId);
  const built = buildMimeMessage({
    fromName: fromName || connection.name || '',
    fromEmail: connection.email,
    toEmail,
    subject,
    html,
    text,
    messageId,
    unsubscribeUrl,
  });

  const res = await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw: built.raw },
  });

  return {
    gmailMessageId: res.data?.id || null,
    gmailThreadId: res.data?.threadId || null,
    rfcMessageId: built.messageId,
  };
}

export async function disconnectGmailAccount(userId) {
  const conn = await db.get('SELECT * FROM gmail_connections WHERE user_id = $1', [userId]);
  if (!conn) return;

  if (config.google.configured) {
    try {
      const client = createOAuthClient();
      const tokenToRevoke = conn.refresh_token_enc
        ? decryptSecret(conn.refresh_token_enc)
        : conn.access_token_enc
          ? decryptSecret(conn.access_token_enc)
          : null;
      if (tokenToRevoke) {
        await client.revokeToken(tokenToRevoke);
      }
    } catch {
      // Continue deleting local tokens even if already revoked externally
    }
  }

  await db.run('DELETE FROM gmail_connections WHERE user_id = $1', [userId]);
  emitUserEvent(userId, 'gmail:updated', { connected: false, email: null });
}
