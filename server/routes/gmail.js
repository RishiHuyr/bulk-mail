import express from 'express';
import { config } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import {
  disconnectGmailAccount,
  generateAuthUrlForUser,
  getGmailStatus,
  handleOAuthCallback,
} from '../services/gmail.js';

const router = express.Router();

// Public callback endpoint redirected to by Google OAuth 2.0 (verified via server-side CSRF state)
router.get('/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) {
    const url = new URL(config.appUrl);
    url.searchParams.set('gmail', 'error');
    url.searchParams.set('message', String(error));
    return res.redirect(url.toString());
  }

  try {
    await handleOAuthCallback({ code: String(code || ''), state: String(state || '') });
    const url = new URL(config.appUrl);
    url.searchParams.set('gmail', 'connected');
    return res.redirect(url.toString());
  } catch (err) {
    const url = new URL(config.appUrl);
    url.searchParams.set('gmail', 'error');
    url.searchParams.set('message', err.message || 'OAuth authorization failed');
    return res.redirect(url.toString());
  }
});

router.get('/status', requireAuth, async (req, res, next) => {
  try {
    const status = await getGmailStatus(req.user.id);
    return res.json(status);
  } catch (err) {
    return next(err);
  }
});

router.get('/auth-url', requireAuth, async (req, res, next) => {
  try {
    const url = await generateAuthUrlForUser(req.user.id);
    return res.json({ url });
  } catch (err) {
    return next(err);
  }
});

router.post('/disconnect', requireAuth, async (req, res, next) => {
  try {
    await disconnectGmailAccount(req.user.id);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
