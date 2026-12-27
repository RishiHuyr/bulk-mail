import express from 'express';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { getSentTodayCount } from '../services/gmail.js';

const router = express.Router();

router.get('/', async (req, res, next) => {
  try {
    const userId = req.user.id;

    const [contactRow, suppressionRow, campaignAgg, recentCampaigns, settings, sentToday] =
      await Promise.all([
        db.get('SELECT COUNT(*) AS count FROM contacts WHERE user_id = $1', [userId]),
        db.get('SELECT COUNT(*) AS count FROM suppression_list WHERE user_id = $1', [userId]),
        db.get(
          `SELECT
             COALESCE(SUM(sent_count), 0) AS sent,
             COALESCE(SUM(failed_count), 0) AS failed,
             COALESCE(SUM(pending_count), 0) AS pending
           FROM campaigns WHERE user_id = $1`,
          [userId],
        ),
        db.all(
          `SELECT id, name, subject, status, pause_reason, total_recipients,
                  sent_count, failed_count, pending_count, skipped_count, cancelled_count,
                  created_at, completed_at
           FROM campaigns
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 8`,
          [userId],
        ),
        db.get('SELECT default_daily_limit FROM user_settings WHERE user_id = $1', [userId]),
        getSentTodayCount(userId),
      ]);

    // Build last-7-days activity series cleanly in JS for SQLite/Postgres parity
    const startDate = new Date();
    startDate.setUTCHours(0, 0, 0, 0);
    startDate.setUTCDate(startDate.getUTCDate() - 6);

    const recentDeliveries = await db.all(
      `SELECT r.status, COALESCE(r.sent_at, r.updated_at) AS ts
       FROM campaign_recipients r
       INNER JOIN campaigns c ON c.id = r.campaign_id
       WHERE c.user_id = $1
         AND r.status IN ('sent', 'failed')
         AND COALESCE(r.sent_at, r.updated_at) >= $2`,
      [userId, startDate.toISOString()],
    );

    const dayBuckets = new Map();
    for (let i = 0; i < 7; i++) {
      const d = new Date(startDate);
      d.setUTCDate(startDate.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      dayBuckets.set(key, { date: key, label, sent: 0, failed: 0 });
    }

    for (const row of recentDeliveries) {
      const dayKey = String(row.ts || '').slice(0, 10);
      const bucket = dayBuckets.get(dayKey);
      if (bucket) {
        if (row.status === 'sent') bucket.sent += 1;
        if (row.status === 'failed') bucket.failed += 1;
      }
    }

    return res.json({
      metrics: {
        totalContacts: Number(contactRow?.count || 0),
        totalSuppressed: Number(suppressionRow?.count || 0),
        totalSent: Number(campaignAgg?.sent || 0),
        totalFailed: Number(campaignAgg?.failed || 0),
        totalPending: Number(campaignAgg?.pending || 0),
        sentToday,
        dailyLimit: Number(settings?.default_daily_limit || config.queue.defaultDailyLimit),
      },
      recentCampaigns,
      dailySeries: Array.from(dayBuckets.values()),
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
