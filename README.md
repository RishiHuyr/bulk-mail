# Sendcraft — Bulk Email Sender Web Application

A modern, production-ready Bulk Email Sender built with **React**, **Tailwind CSS**, **TipTap**, **Node.js / Express**, **PostgreSQL** (with zero-setup local SQLite via Node's built-in `node:sqlite`), and **Google OAuth 2.0 / Gmail API**.

Sendcraft lets users upload CSV lists of opted-in contacts, validate and deduplicate addresses, compose personalized rich-text messages, connect their own Gmail account securely without ever entering a password, send emails individually through a quota-aware background queue, monitor live progress over Server-Sent Events (SSE), manage suppression lists, and export delivery reports.

---

## Features

- **Dashboard**: Real-time totals for contacts, sent, failed, and pending emails; 7-day outbound activity chart; active queue live monitor; daily quota tracker; guided setup checklist.
- **CSV Upload & Contacts**:
  - Drag-and-drop CSV upload (hundreds or thousands of rows, up to 10 MB).
  - Automatic detection of Email, Name (`Name` or `First Name` + `Last Name`), and Company columns — with manual override dropdowns.
  - Format validation, case-insensitive deduplication, suppression matching, and live summary counts (Total / Valid / Invalid / Duplicate).
  - Paginated preview, search, list batch filtering, individual/bulk selection, manual contact creation, and CSV export.
  - Includes a realistic test file at [`examples/sample-contacts.csv`](./examples/sample-contacts.csv) and a one-click **Download Sample CSV** button.
- **Rich-Text Email Composer**:
  - TipTap editor supporting bold, italic, underline, strikethrough, headings, bullet & numbered lists, quotes, dividers, links, undo/redo, and clear formatting.
  - Custom sender display name and subject line.
  - Personalization variables: `{{name}}`, `{{email}}`, `{{company}}`, plus any custom CSV columns (and fallback syntax like `{{name|there}}`).
  - Live desktop/mobile preview modal using real imported contacts.
  - **Send Test Email to Self** via the connected Gmail account.
- **Google OAuth 2.0 & Gmail API Integration**:
  - Uses least-privilege scopes (`gmail.send`, `userinfo.email`, `userinfo.profile`).
  - Never asks for or stores Gmail passwords.
  - CSRF-protected OAuth `state` parameter stored server-side.
  - Access and refresh tokens encrypted at rest using **AES-256-GCM**.
  - Automatic token refresh persisted securely, clear connected-account UI, and one-click token revocation / disconnect.
  - Honest Setup Screen when `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` are not configured — never simulates or fakes sending success.
- **Quota-Aware Background Sending Queue**:
  - Sends individually with a single `To:` header (never exposes other recipients in CC/BCC).
  - Configurable inter-email delay (with gentle jitter), per-minute rate limit, daily cap, and max retries.
  - Atomic database claiming with deterministic `idempotency_key` (`campaignId:email`) and RFC 5322 `Message-ID` so retries and restarts never double-send.
  - Automatic campaign pause on Gmail quota / rate-limit errors (`429`, `userRateLimitExceeded`, `dailyLimitExceeded`) or revoked auth (`401`, `invalid_grant`).
  - Exponential backoff retries for transient network/5xx errors; hard bounce auto-suppression.
  - Pause, Resume, Cancel, and Retry Failed controls with real-time SSE updates.
- **Campaign History & Exports**:
  - Recipient-level delivery log with statuses (`sent`, `failed`, `pending`, `skipped`, `cancelled`), attempts, Gmail message ID, timestamps, and exact error messages.
  - Download **Sent CSV**, **Failed CSV**, **Full CSV**, or printable **HTML/JSON Campaign Reports** (with CSV formula-injection escaping).
- **Security & Compliance**:
  - Workspace authentication with `crypto.scrypt` salted password hashing + timing-safe verification and `HttpOnly`, `SameSite=Lax` sessions stored hashed in DB.
  - Mandatory opt-in confirmation checkbox before launching any campaign.
  - Unique HMAC-signed one-click unsubscribe link embedded in every campaign email + RFC 8058 `List-Unsubscribe` / `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers.
  - Suppression list automatically blocks unsubscribed and hard-bounced addresses (even mid-campaign).
  - Configurable sender postal address footer, HTML sanitization (`sanitize-html`), Helmet headers, CORS controls, rate limiting, and CRLF header-injection protection.

---

## Project Architecture

```text
├── .env.example                    # Environment configuration template
├── package.json                    # Root scripts & backend dependencies
├── examples/
│   └── sample-contacts.csv         # Sample CSV with valid, duplicate, and invalid rows
├── server/
│   ├── index.js                    # Express entry, middleware, SSE, SPA serving
│   ├── config.js                   # Environment config loader & secret validation
│   ├── db/
│   │   ├── index.js                # Dual DB adapter (PostgreSQL pg / built-in node:sqlite)
│   │   ├── schema.postgres.sql     # Complete production PostgreSQL schema
│   │   ├── schema.sqlite.sql       # Mirror SQLite schema for zero-setup local dev
│   │   └── init.js                 # Schema bootstrap CLI
│   ├── middleware/
│   │   ├── auth.js                 # Session cookie auth middleware
│   │   └── errorHandler.js         # Safe JSON error responses
│   ├── services/
│   │   ├── events.js               # Per-user SSE event bus
│   │   ├── gmail.js                # Google OAuth 2.0, token encryption/refresh, Gmail send, error classifier
│   │   └── queue.js                # Persistent background queue, rate limiter, retries, auto-pause
│   ├── routes/
│   │   ├── auth.js                 # Register, login, logout, session check
│   │   ├── dashboard.js            # KPI metrics, 7-day series, recent campaigns
│   │   ├── gmail.js                # OAuth status, auth URL, callback, disconnect
│   │   ├── contacts.js             # CSV preview/import, CRUD, batches, export, suppression list
│   │   ├── campaigns.js            # Drafts, test send, launch, pause/resume/cancel, exports, reports
│   │   ├── settings.js             # Sending defaults & compliance footer
│   │   └── unsubscribe.js          # Public HMAC-verified GET + RFC 8058 POST unsubscribe
│   └── utils/
│       ├── crypto.js               # scrypt, AES-256-GCM, SHA-256, HMAC tokens
│       ├── email.js                # Validation, sanitization, templates, MIME builder, CSV export
│       └── csv.js                  # Server-side CSV parsing & smart column detection
├── client/
│   ├── package.json                # React, Vite, Tailwind, TipTap, PapaParse, Lucide
│   └── src/
│       ├── App.jsx
│       ├── lib/                    # API client, CSV parser, formatting helpers
│       ├── context/                # Auth/SSE context & Toast notifications
│       ├── components/             # UI kit, Sidebar/AppShell, GmailSetupGuide, TipTap editor, Modals
│       └── pages/                  # Auth, Dashboard, Contacts, Create Campaign, History, Settings
└── tests/
    └── core.test.js                # Unit & API integration tests (node:test)
```

---

## Requirements

- **Node.js 22.5+** (recommended: Node 22 LTS or Node 24+; required for built-in `node:sqlite` local mode — PostgreSQL works on any modern Node version).
- **npm 10+**
- Optional for production: **PostgreSQL 14+**
- Required for sending real emails: **Google Cloud project** with Gmail API enabled and OAuth 2.0 credentials.

---

## Installation & Local Setup

1. **Install dependencies** (backend + frontend):
   ```bash
   npm run install:all
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env
   ```
   Generate strong secrets (recommended even in dev, **required** in production):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Set `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, and `UNSUBSCRIBE_SECRET` in `.env`.

   > **Database**: Leave `DATABASE_URL` empty to use persistent zero-setup SQLite (`server/data/sendcraft.db`). To use PostgreSQL instead, set `DATABASE_URL=postgres://user:password@localhost:5432/sendcraft`.

3. **Initialize the database schema** (also happens automatically on server start):
   ```bash
   npm run db:init
   ```

4. **Start the development servers** (Express API on `:4000` + Vite React on `:5173`):
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173`.

5. **Run automated tests**:
   ```bash
   npm test
   ```

6. **Production build & single-server start**:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```
   When `client/dist` exists, Express serves the built SPA and all `/api` and `/unsubscribe` routes from the single server port (`PORT`, default `4000`).

---

## Google OAuth 2.0 & Gmail API Setup

Sendcraft **never** requests your Gmail password. To connect real Gmail accounts:

1. Go to [Google Cloud Console](https://console.cloud.google.com/).
2. Create a new project (or pick an existing one).
3. Navigate to **APIs & Services → Library**, search for **Gmail API**, and click **Enable**.
4. Navigate to **APIs & Services → OAuth consent screen**:
   - Choose **External** (or **Internal** for Google Workspace organizations).
   - Fill in app name, support email, and developer contact email.
   - Add the scopes:
     - `https://www.googleapis.com/auth/gmail.send`
     - `https://www.googleapis.com/auth/userinfo.email`
     - `https://www.googleapis.com/auth/userinfo.profile`
   - While in **Testing** mode, add your Gmail address under **Test users**.
   - *(Before launching to external users publicly, submit your app for Google OAuth verification since `gmail.send` is a sensitive scope.)*
5. Navigate to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Authorized JavaScript origins: `http://localhost:5173` (and your production HTTPS domain).
   - Authorized redirect URIs:
     - Local dev: `http://localhost:4000/api/gmail/callback`
     - Production: `https://your-domain.com/api/gmail/callback`
6. Copy **Client ID** and **Client Secret** into your `.env`:
   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your-client-secret
   GOOGLE_REDIRECT_URI=http://localhost:4000/api/gmail/callback
   ```
7. Restart the backend server, sign in to Sendcraft, open **Settings**, and click **Connect with Google**.

---

## Database Schema

The complete relational schema is provided in:
- **PostgreSQL (production)**: [`server/db/schema.postgres.sql`](./server/db/schema.postgres.sql)
- **SQLite (local dev)**: [`server/db/schema.sqlite.sql`](./server/db/schema.sqlite.sql)

Core tables:
- `users` — workspace accounts (`password_hash` via `scrypt`).
- `sessions` — SHA-256 hashed session tokens with expiry.
- `oauth_states` — short-lived CSRF state tokens for Google OAuth flow.
- `gmail_connections` — encrypted `access_token_enc` and `refresh_token_enc` (AES-256-GCM), profile info, reconnect health.
- `user_settings` — sender name, queue delay, per-minute rate, daily cap, retry count, physical address, unsubscribe text.
- `contact_batches` — CSV upload metadata and validation counts.
- `contacts` — deduplicated contacts scoped per user (`UNIQUE (user_id, email)`) with `custom_fields` (`JSONB` on Postgres).
- `suppression_list` — unsubscribed, hard-bounced, complained, and manually blocked emails (`UNIQUE (user_id, email)`).
- `campaigns` — campaign template, sender details, queue settings, opt-in audit timestamp, aggregate counters, status lifecycle.
- `campaign_recipients` — per-recipient delivery ledger with `idempotency_key`, RFC `Message-ID`, Gmail message ID, retry schedule, error details.
- `campaign_events` — audit log of queue pauses, retries, manual actions, and completions.

---

## Gmail Quota & Compliance Best Practices

- **Individual consumer Gmail accounts**: Google enforces roughly ~500 recipients/day (and lower burst limits).
- **Google Workspace accounts**: Typically ~2,000 messages/day depending on plan and account age.
- Sendcraft defaults to a conservative **1.5s delay**, **30/min**, and **450/day** cap — adjust carefully in Settings.
- **Compliance obligations**:
  - Only email recipients who explicitly opted in or have another valid lawful basis.
  - Honor unsubscribes immediately (Sendcraft handles this automatically via HMAC-signed links and RFC 8058 headers).
  - Include your organization name and physical postal address in **Settings → Compliance & Footer** for CAN-SPAM / regional compliance.
  - Never use Sendcraft for unsolicited bulk email or spam.

---

## Deployment Checklist

1. Provision a **PostgreSQL 14+** database and set `DATABASE_URL` (plus `DATABASE_SSL=true` if required by your host).
2. Configure environment variables on your hosting provider (Render, Railway, Fly.io, AWS, DigitalOcean, etc.):
   - `NODE_ENV=production`
   - `PORT=4000` (or host-assigned port)
   - `APP_URL=https://your-domain.com`
   - `API_BASE_URL=https://your-domain.com`
   - Strong random 64-char hex values for `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `UNSUBSCRIBE_SECRET`
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://your-domain.com/api/gmail/callback`
3. Add the production HTTPS redirect URI in Google Cloud Console.
4. Build & start:
   ```bash
   npm run install:all
   npm run build
   npm run db:init
   npm start
   ```
5. Ensure HTTPS terminates at your load balancer/reverse proxy so session cookies receive the `Secure` attribute.
6. *Scaling note*: For multi-instance deployments, move the in-process queue trigger to Redis/BullMQ or Postgres `FOR UPDATE SKIP LOCKED` polling (the `campaign_recipients` table already carries `idempotency_key` and atomic `pending → sending` claiming).
#   b u l k - m a i l  
 