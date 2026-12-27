import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';

// In development, persist randomly generated secrets locally so sessions &
// encrypted OAuth tokens remain readable across restarts without hardcoding secrets.
function loadOrCreateDevSecrets() {
  if (isProd) return {};
  const secretPath = path.join(ROOT_DIR, 'server', 'data', '.dev-secrets.json');
  try {
    if (fs.existsSync(secretPath)) {
      return JSON.parse(fs.readFileSync(secretPath, 'utf8'));
    }
  } catch {
    // Regenerate cleanly below
  }
  const generated = {
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    TOKEN_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
    UNSUBSCRIBE_SECRET: crypto.randomBytes(32).toString('hex'),
  };
  fs.mkdirSync(path.dirname(secretPath), { recursive: true });
  fs.writeFileSync(secretPath, JSON.stringify(generated, null, 2), { mode: 0o600 });
  return generated;
}

const isPlaceholder = (val) =>
  !val || val.startsWith('replace-with-') || val.length < 16;

const needsDevFallback =
  isPlaceholder(process.env.SESSION_SECRET) ||
  isPlaceholder(process.env.TOKEN_ENCRYPTION_KEY) ||
  isPlaceholder(process.env.UNSUBSCRIBE_SECRET);

if (isProd && needsDevFallback) {
  throw new Error(
    'Missing required security secrets in production. Set SESSION_SECRET, TOKEN_ENCRYPTION_KEY, and UNSUBSCRIBE_SECRET in environment variables.',
  );
}

const devSecrets = needsDevFallback ? loadOrCreateDevSecrets() : {};

const port = Number(process.env.PORT || 4000);
const appUrl = (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, '');
const apiBaseUrl = (process.env.API_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');

const dbUrl = (process.env.DATABASE_URL || '').trim();
const rawClient = (process.env.DB_CLIENT || 'auto').toLowerCase();
const dbClient =
  rawClient === 'postgres' || rawClient === 'pg'
    ? 'postgres'
    : rawClient === 'sqlite'
      ? 'sqlite'
      : dbUrl
        ? 'postgres'
        : 'sqlite';

const rawSqlitePath = (process.env.SQLITE_PATH || './server/data/sendcraft.db').trim();
const sqlitePath =
  rawSqlitePath === ':memory:' ? ':memory:' : path.resolve(ROOT_DIR, rawSqlitePath);

const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const googleRedirectUri =
  (process.env.GOOGLE_REDIRECT_URI || `${apiBaseUrl}/api/gmail/callback`).trim();

export const config = {
  env: NODE_ENV,
  isProd,
  port,
  appUrl,
  apiBaseUrl,
  sessionSecret: !isPlaceholder(process.env.SESSION_SECRET)
    ? process.env.SESSION_SECRET
    : devSecrets.SESSION_SECRET,
  tokenEncryptionKey: !isPlaceholder(process.env.TOKEN_ENCRYPTION_KEY)
    ? process.env.TOKEN_ENCRYPTION_KEY
    : devSecrets.TOKEN_ENCRYPTION_KEY,
  unsubscribeSecret: !isPlaceholder(process.env.UNSUBSCRIBE_SECRET)
    ? process.env.UNSUBSCRIBE_SECRET
    : devSecrets.UNSUBSCRIBE_SECRET,
  db: {
    client: dbClient,
    url: dbUrl,
    sqlitePath,
    ssl: String(process.env.DATABASE_SSL || 'false').toLowerCase() === 'true',
  },
  google: {
    clientId: googleClientId,
    clientSecret: googleClientSecret,
    redirectUri: googleRedirectUri,
    configured: Boolean(googleClientId && googleClientSecret),
    scopes: [
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
    ],
  },
  queue: {
    defaultDelayMs: Math.max(250, Number(process.env.DEFAULT_DELAY_MS || 15000)),
    defaultMaxPerMinute: Math.max(1, Number(process.env.DEFAULT_MAX_PER_MINUTE || 4)),
    defaultDailyLimit: Math.max(1, Number(process.env.DEFAULT_DAILY_LIMIT || 100)),
    defaultMaxRetries: Math.max(0, Number(process.env.DEFAULT_MAX_RETRIES || 3)),
    pollIntervalMs: Math.max(250, Number(process.env.QUEUE_POLL_INTERVAL_MS || 1000)),
    batchSize: Math.max(1, Number(process.env.QUEUE_BATCH_SIZE || 20)),
    batchCooldownMs: Math.max(0, Number(process.env.QUEUE_BATCH_COOLDOWN_MS || 120000)),
  },
};
