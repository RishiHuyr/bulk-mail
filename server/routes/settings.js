import express from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';

const router = express.Router();

const settingsSchema = z.object({
  defaultSenderName: z.string().trim().max(120).default(''),
  defaultDelayMs: z.number().int().min(250).max(120000),
  defaultMaxPerMinute: z.number().int().min(1).max(120),
  defaultDailyLimit: z.number().int().min(1).max(2000),
  defaultMaxRetries: z.number().int().min(0).max(6),
  physicalAddress: z.string().trim().max(500).default(''),
  unsubscribeText: z.string().trim().min(3).max(160).default('Unsubscribe from future emails'),
});

router.get('/', async (req, res, next) => {
  try {
    let settings = await db.get('SELECT * FROM user_settings WHERE user_id = $1', [req.user.id]);
    if (!settings) {
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO user_settings (
           user_id, default_sender_name, default_delay_ms, default_max_per_minute,
           default_daily_limit, default_max_retries, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          req.user.id,
          req.user.name || '',
          config.queue.defaultDelayMs,
          config.queue.defaultMaxPerMinute,
          config.queue.defaultDailyLimit,
          config.queue.defaultMaxRetries,
          now,
        ],
      );
      settings = await db.get('SELECT * FROM user_settings WHERE user_id = $1', [req.user.id]);
    }
    return res.json({ settings });
  } catch (err) {
    return next(err);
  }
});

router.put('/', async (req, res, next) => {
  try {
    const parsed = settingsSchema.parse(req.body);
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO user_settings (
         user_id, default_sender_name, default_delay_ms, default_max_per_minute,
         default_daily_limit, default_max_retries, physical_address, unsubscribe_text, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id) DO UPDATE SET
         default_sender_name = EXCLUDED.default_sender_name,
         default_delay_ms = EXCLUDED.default_delay_ms,
         default_max_per_minute = EXCLUDED.default_max_per_minute,
         default_daily_limit = EXCLUDED.default_daily_limit,
         default_max_retries = EXCLUDED.default_max_retries,
         physical_address = EXCLUDED.physical_address,
         unsubscribe_text = EXCLUDED.unsubscribe_text,
         updated_at = EXCLUDED.updated_at`,
      [
        req.user.id,
        parsed.defaultSenderName,
        parsed.defaultDelayMs,
        parsed.defaultMaxPerMinute,
        parsed.defaultDailyLimit,
        parsed.defaultMaxRetries,
        parsed.physicalAddress,
        parsed.unsubscribeText,
        now,
      ],
    );

    const settings = await db.get('SELECT * FROM user_settings WHERE user_id = $1', [req.user.id]);
    return res.json({ settings });
  } catch (err) {
    return next(err);
  }
});

export default router;
