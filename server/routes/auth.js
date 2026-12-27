import express from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256,
  verifyPassword,
} from '../utils/crypto.js';
import { normalizeEmail } from '../utils/email.js';
import { getSessionUser, SESSION_COOKIE_NAME, SESSION_TTL_MS } from '../middleware/auth.js';

const router = express.Router();

const registerSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().email('Valid email is required').max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd && config.appUrl.startsWith('https://'),
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

async function createSession(userId) {
  const token = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await db.run(
    'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, sha256(token), expiresAt],
  );
  return token;
}

router.get('/me', async (req, res, next) => {
  try {
    const user = await getSessionUser(req);
    if (!user) return res.json({ user: null });
    return res.json({
      user: { id: user.id, name: user.name, email: user.email, createdAt: user.created_at },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const parsed = registerSchema.parse(req.body);
    const email = normalizeEmail(parsed.email);

    const existing = await db.get('SELECT id FROM users WHERE email = $1', [email]);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(parsed.password);
    const result = await db.run(
      `INSERT INTO users (name, email, password_hash, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $4)
       RETURNING id, name, email, created_at`,
      [parsed.name, email, passwordHash, now],
    );
    const user = result.rows[0];

    await db.run(
      `INSERT INTO user_settings (
         user_id, default_sender_name, default_delay_ms, default_max_per_minute,
         default_daily_limit, default_max_retries, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        user.id,
        user.name,
        config.queue.defaultDelayMs,
        config.queue.defaultMaxPerMinute,
        config.queue.defaultDailyLimit,
        config.queue.defaultMaxRetries,
        now,
      ],
    );

    const token = await createSession(user.id);
    setSessionCookie(res, token);

    return res.status(201).json({
      user: { id: Number(user.id), name: user.name, email: user.email, createdAt: user.created_at },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const email = normalizeEmail(parsed.email);

    const user = await db.get('SELECT id, name, email, password_hash, created_at FROM users WHERE email = $1', [
      email,
    ]);
    if (!user || !verifyPassword(parsed.password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = await createSession(user.id);
    setSessionCookie(res, token);

    return res.json({
      user: { id: Number(user.id), name: user.name, email: user.email, createdAt: user.created_at },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken) {
      await db.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(rawToken)]);
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
