import express from 'express';
import { db } from '../db/index.js';
import { verifyUnsubscribeToken } from '../utils/crypto.js';
import { escapeHtml } from '../utils/email.js';
import { emitUserEvent } from '../services/events.js';
import { recalculateCampaignCounts } from '../services/queue.js';

const router = express.Router();

async function recordUnsubscribe(token) {
  const verified = verifyUnsubscribeToken(token);
  if (!verified) return null;

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO suppression_list (user_id, email, reason, notes, created_at)
     VALUES ($1, $2, 'unsubscribed', $3, $4)
     ON CONFLICT (user_id, email) DO UPDATE SET reason = 'unsubscribed', notes = EXCLUDED.notes`,
    [
      verified.userId,
      verified.email,
      verified.campaignId ? `One-click unsubscribe from campaign #${verified.campaignId}` : 'One-click unsubscribe',
      now,
    ],
  );

  // Immediately skip any pending deliveries to this address for this sender
  const affected = await db.all(
    `SELECT DISTINCT campaign_id FROM campaign_recipients
     WHERE status = 'pending'
       AND email = $1
       AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = $2)`,
    [verified.email, verified.userId],
  );

  await db.run(
    `UPDATE campaign_recipients
     SET status = 'skipped', last_error = 'Skipped: recipient unsubscribed', updated_at = $1
     WHERE status = 'pending'
       AND email = $2
       AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = $3)`,
    [now, verified.email, verified.userId],
  );

  for (const row of affected) {
    const counts = await recalculateCampaignCounts(row.campaign_id);
    emitUserEvent(verified.userId, 'campaign:updated', { campaignId: row.campaign_id, ...counts });
  }

  emitUserEvent(verified.userId, 'contacts:updated', {});
  emitUserEvent(verified.userId, 'dashboard:updated', {});
  return verified;
}

// RFC 8058 One-Click Unsubscribe POST
router.post('/:token', async (req, res, next) => {
  try {
    const result = await recordUnsubscribe(req.params.token);
    if (!result) return res.status(400).json({ error: 'Invalid unsubscribe link.' });
    return res.status(200).json({ ok: true, email: result.email });
  } catch (err) {
    return next(err);
  }
});

// Friendly human-facing unsubscribe confirmation page
router.get('/:token', async (req, res, next) => {
  try {
    const result = await recordUnsubscribe(req.params.token);
    if (!result) {
      return res
        .status(400)
        .send(
          `<!doctype html><html><head><meta charset="utf-8"><title>Invalid Link</title></head>
          <body style="font-family:system-ui,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;max-width:440px;text-align:center;">
              <h1 style="margin:0 0 8px;font-size:20px;color:#0f172a;">Invalid unsubscribe link</h1>
              <p style="margin:0;font-size:14px;color:#64748b;">This unsubscribe token could not be verified or may have been altered.</p>
            </div>
          </body></html>`,
        );
    }

    return res
      .status(200)
      .send(
        `<!doctype html><html><head><meta charset="utf-8"><title>Unsubscribed</title></head>
        <body style="font-family:system-ui,sans-serif;background:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:16px;">
          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:36px;max-width:460px;text-align:center;box-shadow:0 8px 30px -12px rgba(15,23,42,0.1);">
            <div style="width:48px;height:48px;border-radius:999px;background:#dcfce7;color:#15803d;display:inline-flex;align-items:center;justify-content:center;font-size:24px;margin-bottom:14px;">✓</div>
            <h1 style="margin:0 0 8px;font-size:22px;color:#0f172a;">You're unsubscribed</h1>
            <p style="margin:0;font-size:14px;line-height:1.6;color:#475569;">
              <strong>${escapeHtml(result.email)}</strong> has been added to the sender's suppression list and will no longer receive campaign emails.
            </p>
          </div>
        </body></html>`,
      );
  } catch (err) {
    return next(err);
  }
});

export default router;
