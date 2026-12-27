import { db } from '../db/index.js';
import { sha256 } from '../utils/crypto.js';

export const SESSION_COOKIE_NAME = 'sendcraft_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function getSessionUser(req) {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawToken) return null;

  const session = await db.get(
    `SELECT s.id AS session_id, s.expires_at, u.id, u.name, u.email, u.created_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [sha256(rawToken)],
  );

  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    await db.run('DELETE FROM sessions WHERE id = $1', [session.session_id]);
    return null;
  }

  return {
    id: Number(session.id),
    name: session.name,
    email: session.email,
    created_at: session.created_at,
    session_id: Number(session.session_id),
  };
}

export async function requireAuth(req, res, next) {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Authentication required', code: 'UNAUTHORIZED' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}
