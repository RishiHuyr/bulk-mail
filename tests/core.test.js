import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';

// Isolate tests with an in-memory SQLite database & deterministic test secrets
process.env.NODE_ENV = 'test';
process.env.DB_CLIENT = 'sqlite';
process.env.SQLITE_PATH = ':memory:';
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';
process.env.TOKEN_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
process.env.UNSUBSCRIBE_SECRET = 'test-unsub-secret-0123456789abcdef0123456789abcdef';
process.env.GOOGLE_CLIENT_ID = '';
process.env.GOOGLE_CLIENT_SECRET = '';

const { db } = await import('../server/db/index.js');
const { createApp } = await import('../server/index.js');
const {
  hashPassword,
  verifyPassword,
  encryptSecret,
  decryptSecret,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} = await import('../server/utils/crypto.js');
const {
  isValidEmail,
  sanitizeEmailHtml,
  renderTemplate,
  buildMimeMessage,
  escapeCsvCell,
} = await import('../server/utils/email.js');
const { classifyGmailError } = await import('../server/services/gmail.js');
const { computePacingDelayMs } = await import('../server/services/queue.js');
const { parseCsvBuffer, analyzeCsvRecords } = await import('../server/utils/csv.js');

let server;
let baseUrl;
let cookieHeader = '';

before(async () => {
  await db.init();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await db.close();
});

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (cookieHeader) headers.cookie = cookieHeader;
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['content-type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const setCookie = res.headers.getSetCookie?.() || [];
  if (setCookie.length > 0) {
    cookieHeader = setCookie.map((c) => c.split(';')[0]).join('; ');
  }
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json()
    : await res.text();
  return { res, data };
}

// -------------------------------------------------------------------
// Unit tests
// -------------------------------------------------------------------
test('crypto helpers: scrypt password hashing, AES-256-GCM, and HMAC unsubscribe tokens', () => {
  const hashed = hashPassword('Str0ngPass!23');
  assert.equal(verifyPassword('Str0ngPass!23', hashed), true);
  assert.equal(verifyPassword('WrongPass', hashed), false);

  const secret = 'ya29.mock-oauth-token-value';
  const encrypted = encryptSecret(secret);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptSecret(encrypted), secret);

  const token = signUnsubscribeToken({ userId: 7, email: 'USER@Example.com', campaignId: 42 });
  const verified = verifyUnsubscribeToken(token);
  assert.deepEqual(verified, { userId: 7, email: 'user@example.com', campaignId: 42 });
  assert.equal(verifyUnsubscribeToken(`${token}tampered`), null);
});

test('email utils: validation, sanitization, personalization, MIME builder, CSV formula guard', () => {
  assert.equal(isValidEmail('maya.patel@northstarlabs.example'), true);
  assert.equal(isValidEmail('bad-email'), false);
  assert.equal(isValidEmail('user@invalidlocal'), false);
  assert.equal(isValidEmail('a..b@example.com'), false);

  const dirty = '<p>Hello <script>alert(1)</script><a href="javascript:alert(2)">click</a><a href="https://example.com">ok</a></p>';
  const clean = sanitizeEmailHtml(dirty);
  assert.ok(!clean.includes('<script>'));
  assert.ok(!clean.includes('javascript:'));
  assert.ok(clean.includes('https://example.com'));

  const rendered = renderTemplate(
    'Hi {{name|there}} from {{company}} ({{role}})!',
    { name: '<b>Maya</b>', company: 'Northstar', custom_fields: { role: 'Lead' } },
    { escapeValues: true },
  );
  assert.equal(rendered, 'Hi &lt;b&gt;Maya&lt;/b&gt; from Northstar (Lead)!');

  const mime = buildMimeMessage({
    fromName: 'Alex\r\nBcc: evil@attacker.com',
    fromEmail: 'alex@gmail.com',
    toEmail: 'maya@example.com',
    subject: 'Héllo\r\nInjected: yes',
    html: '<p>Hi Maya</p>',
    unsubscribeUrl: 'https://example.com/unsubscribe/abc',
  });
  const decoded = Buffer.from(mime.raw, 'base64url').toString('utf8');
  assert.ok(!decoded.includes('\r\nBcc: evil@attacker.com'));
  assert.ok(decoded.includes('List-Unsubscribe: <https://example.com/unsubscribe/abc>'));
  assert.ok(decoded.includes('List-Unsubscribe-Post: List-Unsubscribe=One-Click'));
  assert.ok(decoded.includes('multipart/alternative'));

  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('Hello, "world"'), '"Hello, ""world"""');
});

test('gmail error classifier handles quota, auth, temporary, and bounce errors', () => {
  const quotaErr = { code: 429, response: { data: { error: { message: 'User rate limit exceeded', errors: [{ reason: 'userRateLimitExceeded' }] } } } };
  assert.equal(classifyGmailError(quotaErr).kind, 'quota');
  assert.equal(classifyGmailError(quotaErr).pauseCampaign, true);

  const authErr = { code: 401, message: 'invalid_grant: Token has been expired or revoked.' };
  assert.equal(classifyGmailError(authErr).kind, 'auth');
  assert.equal(classifyGmailError(authErr).pauseCampaign, true);

  const scopeErr = { code: 403, message: 'Request had insufficient authentication scopes.' };
  assert.equal(classifyGmailError(scopeErr).kind, 'auth');
  assert.equal(classifyGmailError(scopeErr).pauseCampaign, true);

  const tempErr = { code: 503, message: 'Backend temporarily unavailable' };
  assert.equal(classifyGmailError(tempErr).kind, 'temporary');
  assert.equal(classifyGmailError(tempErr).retryable, true);

  const bounceErr = { code: 400, message: 'Recipient address rejected: user unknown' };
  assert.equal(classifyGmailError(bounceErr).kind, 'bounce');
  assert.equal(classifyGmailError(bounceErr).retryable, false);
});

test('queue pacing enforces rate spacing, jitter bounds, and batch cooldown', () => {
  // Low delayMs + maxPerMinute=4 still paces at >= 15s to prevent bursts
  const spaced = computePacingDelayMs({
    delayMs: 2000,
    maxPerMinute: 4,
    sentInBatch: 1,
    batchSize: 20,
    batchCooldownMs: 120000,
    random: () => 0.5,
  });
  assert.equal(spaced.effectiveDelay, 15000);
  assert.equal(spaced.jitter, Math.floor(15000 * 0.5 * 0.25));
  assert.equal(spaced.shouldCooldown, false);
  assert.equal(spaced.totalWaitMs, spaced.effectiveDelay + spaced.jitter);

  // Every 20th email triggers the batch cooldown pause
  const cooldown = computePacingDelayMs({
    delayMs: 15000,
    maxPerMinute: 4,
    sentInBatch: 20,
    batchSize: 20,
    batchCooldownMs: 120000,
    random: () => 0,
  });
  assert.equal(cooldown.shouldCooldown, true);
  assert.equal(cooldown.cooldownMs, 120000);
  assert.equal(cooldown.totalWaitMs, 120000);
});

test('csv parser detects email, name, and company columns and deduplicates accurately', () => {
  const csv = Buffer.from(
    'Full Name,Work Email,Organization,Role\nMaya,maya@one.com,Northstar,CTO\nDup,MAYA@one.com,Northstar,CTO\nBad,not-an-email,Acme,VP\n',
    'utf8',
  );
  const parsed = parseCsvBuffer(csv);
  assert.equal(parsed.detected.emailCol, 'Work Email');
  assert.equal(parsed.detected.nameCol, 'Full Name');
  assert.equal(parsed.detected.companyCol, 'Organization');

  const analyzed = analyzeCsvRecords(parsed.rows, parsed.detected);
  assert.deepEqual(analyzed.summary, { total: 3, valid: 1, invalid: 1, duplicate: 1 });
  assert.equal(analyzed.valid[0].customFields.role, 'CTO');
});

// -------------------------------------------------------------------
// Full API Integration Flow
// -------------------------------------------------------------------
test('end-to-end API workflow: auth, unconfigured OAuth guard, CSV import, campaign draft, opt-in & unsubscribe', async () => {
  // 1. Health check
  const health = await apiFetch('/api/health');
  assert.equal(health.res.status, 200);
  assert.equal(health.data.ok, true);
  assert.equal(health.data.gmailOAuthConfigured, false);

  // 2. Unauthenticated request blocked
  const unauth = await apiFetch('/api/dashboard');
  assert.equal(unauth.res.status, 401);

  // 3. Register workspace account
  const reg = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: { name: 'Alex Rivera', email: 'alex@northstar.example', password: 'Password123!' },
  });
  assert.equal(reg.res.status, 201);
  assert.equal(reg.data.user.email, 'alex@northstar.example');

  // 4. Gmail status accurately reports unconfigured (never fakes connected!)
  const gmailStatus = await apiFetch('/api/gmail/status');
  assert.equal(gmailStatus.res.status, 200);
  assert.equal(gmailStatus.data.configured, false);
  assert.equal(gmailStatus.data.connected, false);

  const authUrlRes = await apiFetch('/api/gmail/auth-url');
  assert.equal(authUrlRes.res.status, 400);
  assert.equal(authUrlRes.data.code, 'OAUTH_NOT_CONFIGURED');

  // 5. Import contacts with duplicate & invalid filtering
  const imp = await apiFetch('/api/contacts/import', {
    method: 'POST',
    body: {
      batchName: 'Beta Launch',
      filename: 'beta.csv',
      contacts: [
        { email: 'maya@example.com', name: 'Maya Patel', company: 'Northstar' },
        { email: 'MAYA@example.com', name: 'Maya Dup', company: 'Northstar' },
        { email: 'david@example.com', name: 'David Kim', company: 'Harborline' },
        { email: 'not-valid-email', name: 'Bad Row', company: 'Acme' },
      ],
      stats: { total: 4, valid: 2, invalid: 1, duplicate: 1 },
    },
  });
  assert.equal(imp.res.status, 201);
  assert.equal(imp.data.inserted, 2);
  assert.equal(imp.data.duplicatesSkipped, 1);
  assert.equal(imp.data.invalidSkipped, 1);

  // 6. Create draft campaign
  const camp = await apiFetch('/api/campaigns', {
    method: 'POST',
    body: {
      name: 'Spring Update',
      senderName: 'Alex from Northstar',
      subject: 'Hello {{name}}',
      htmlBody: '<p>Hi {{name}}, welcome from {{company}}.</p>',
      selectionMode: 'all',
      optInConfirmed: true,
    },
  });
  assert.equal(camp.res.status, 201);
  assert.equal(camp.data.campaign.total_recipients, 2);
  assert.equal(camp.data.campaign.pending_count, 2);

  // 7. Launch refuses to fake send when Gmail OAuth is not configured
  const launch = await apiFetch(`/api/campaigns/${camp.data.campaign.id}/launch`, {
    method: 'POST',
    body: { optInConfirmed: true },
  });
  assert.equal(launch.res.status, 400);
  assert.equal(launch.data.code, 'OAUTH_NOT_CONFIGURED');

  // 8. One-click unsubscribe suppresses recipient & skips pending rows
  const unsubToken = signUnsubscribeToken({
    userId: reg.data.user.id,
    email: 'maya@example.com',
    campaignId: camp.data.campaign.id,
  });
  const unsubRes = await apiFetch(`/api/unsubscribe/${encodeURIComponent(unsubToken)}`, {
    method: 'POST',
  });
  assert.equal(unsubRes.res.status, 200);
  assert.equal(unsubRes.data.ok, true);

  const supList = await apiFetch('/api/contacts/suppression');
  assert.equal(supList.data.total, 1);
  assert.equal(supList.data.items[0].email, 'maya@example.com');

  const updatedCamp = await apiFetch(`/api/campaigns/${camp.data.campaign.id}`);
  assert.equal(updatedCamp.data.campaign.pending_count, 1);
  assert.equal(updatedCamp.data.campaign.skipped_count, 1);

  // 9. Campaign CSV export & HTML report work cleanly
  const exportCsv = await apiFetch(`/api/campaigns/${camp.data.campaign.id}/export?type=all`);
  assert.equal(exportCsv.res.status, 200);
  assert.ok(exportCsv.data.includes('david@example.com'));
  assert.ok(exportCsv.data.includes('maya@example.com'));
  assert.ok(exportCsv.data.includes('skipped'));

  const report = await apiFetch(`/api/campaigns/${camp.data.campaign.id}/report?format=html`);
  assert.equal(report.res.status, 200);
  assert.ok(report.data.includes('Spring Update'));

  // 10. Dashboard reflects exact real counts
  const dash = await apiFetch('/api/dashboard');
  assert.equal(dash.res.status, 200);
  assert.equal(dash.data.metrics.totalContacts, 2);
  assert.equal(dash.data.metrics.totalSuppressed, 1);
  assert.equal(dash.data.metrics.totalSent, 0);
});
