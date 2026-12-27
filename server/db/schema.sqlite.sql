-- =====================================================================
-- Sendcraft Bulk Email Sender — SQLite Schema (Local Zero-Setup Mode)
-- Mirrors server/db/schema.postgres.sql using Node.js built-in node:sqlite
-- =====================================================================

CREATE TABLE IF NOT EXISTS users (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash      TEXT NOT NULL UNIQUE,
  expires_at      TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS oauth_states (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state_hash      TEXT NOT NULL UNIQUE,
  expires_at      TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS gmail_connections (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id               INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  email                 TEXT NOT NULL,
  name                  TEXT,
  picture               TEXT,
  access_token_enc      TEXT,
  refresh_token_enc     TEXT,
  token_expiry          TEXT,
  scope                 TEXT,
  needs_reconnect       INTEGER NOT NULL DEFAULT 0,
  last_error            TEXT,
  connected_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id                 INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  default_sender_name     TEXT DEFAULT '',
  default_delay_ms        INTEGER NOT NULL DEFAULT 1500,
  default_max_per_minute  INTEGER NOT NULL DEFAULT 30,
  default_daily_limit     INTEGER NOT NULL DEFAULT 450,
  default_max_retries     INTEGER NOT NULL DEFAULT 3,
  physical_address        TEXT DEFAULT '',
  unsubscribe_text        TEXT NOT NULL DEFAULT 'Unsubscribe from future emails',
  updated_at              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS contact_batches (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id           INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  filename          TEXT,
  total_rows        INTEGER NOT NULL DEFAULT 0,
  valid_rows        INTEGER NOT NULL DEFAULT 0,
  invalid_rows      INTEGER NOT NULL DEFAULT 0,
  duplicate_rows    INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_batches_user ON contact_batches(user_id);

CREATE TABLE IF NOT EXISTS contacts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id        INTEGER REFERENCES contact_batches(id) ON DELETE SET NULL,
  email           TEXT NOT NULL,
  name            TEXT DEFAULT '',
  company         TEXT DEFAULT '',
  custom_fields   TEXT NOT NULL DEFAULT '{}',
  status          TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'invalid', 'bounced')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, email)
);
CREATE INDEX IF NOT EXISTS idx_contacts_user ON contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_contacts_batch ON contacts(batch_id);
CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(user_id, email);

CREATE TABLE IF NOT EXISTS suppression_list (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email           TEXT NOT NULL,
  reason          TEXT NOT NULL DEFAULT 'unsubscribed' CHECK (reason IN ('unsubscribed', 'bounced', 'complaint', 'manual')),
  notes           TEXT DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, email)
);
CREATE INDEX IF NOT EXISTS idx_suppression_user_email ON suppression_list(user_id, email);

CREATE TABLE IF NOT EXISTS campaigns (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  sender_name         TEXT DEFAULT '',
  sender_email        TEXT DEFAULT '',
  subject             TEXT NOT NULL,
  html_body           TEXT NOT NULL DEFAULT '',
  text_body           TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'queued', 'sending', 'paused', 'completed', 'completed_with_errors', 'cancelled', 'failed')
  ),
  pause_reason        TEXT,
  delay_ms            INTEGER NOT NULL DEFAULT 1500,
  max_per_minute      INTEGER NOT NULL DEFAULT 30,
  max_retries         INTEGER NOT NULL DEFAULT 3,
  opt_in_confirmed    INTEGER NOT NULL DEFAULT 0,
  opt_in_confirmed_at TEXT,
  total_recipients    INTEGER NOT NULL DEFAULT 0,
  sent_count          INTEGER NOT NULL DEFAULT 0,
  failed_count        INTEGER NOT NULL DEFAULT 0,
  pending_count       INTEGER NOT NULL DEFAULT 0,
  skipped_count       INTEGER NOT NULL DEFAULT 0,
  cancelled_count     INTEGER NOT NULL DEFAULT 0,
  started_at          TEXT,
  completed_at        TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_campaigns_user ON campaigns(user_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);

CREATE TABLE IF NOT EXISTS campaign_recipients (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id         INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id          INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  email               TEXT NOT NULL,
  name                TEXT DEFAULT '',
  company             TEXT DEFAULT '',
  custom_fields       TEXT NOT NULL DEFAULT '{}',
  idempotency_key     TEXT NOT NULL UNIQUE,
  rfc_message_id      TEXT,
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'sending', 'sent', 'failed', 'skipped', 'cancelled')
  ),
  attempts            INTEGER NOT NULL DEFAULT 0,
  next_retry_at       TEXT,
  gmail_message_id    TEXT,
  gmail_thread_id     TEXT,
  last_error          TEXT,
  sent_at             TEXT,
  created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_recipients_campaign_status ON campaign_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_recipients_retry ON campaign_recipients(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_recipients_sent_at ON campaign_recipients(sent_at);

CREATE TABLE IF NOT EXISTS campaign_events (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id     INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  level           TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'warning', 'error')),
  event_type      TEXT NOT NULL,
  message         TEXT NOT NULL,
  meta            TEXT NOT NULL DEFAULT '{}',
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_campaign_events_campaign ON campaign_events(campaign_id);
