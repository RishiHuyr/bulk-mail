import express from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  buildCsv,
  escapeHtml,
  htmlToPlainText,
  renderTemplate,
  sanitizeEmailHtml,
  wrapEmailHtml,
} from '../utils/email.js';
import { getGmailStatus, sendSingleGmailMessage } from '../services/gmail.js';
import { logCampaignEvent, recalculateCampaignCounts, triggerQueueNow } from '../services/queue.js';
import { emitUserEvent } from '../services/events.js';

const router = express.Router();

const campaignSchema = z.object({
  name: z.string().trim().min(1).max(160),
  senderName: z.string().trim().max(120).optional().default(''),
  subject: z.string().trim().min(1, 'Subject is required').max(300),
  htmlBody: z.string().max(250000).default(''),
  delayMs: z.number().int().min(250).max(120000).optional(),
  maxPerMinute: z.number().int().min(1).max(120).optional(),
  maxRetries: z.number().int().min(0).max(6).optional(),
  optInConfirmed: z.boolean().optional().default(false),
  selectionMode: z.enum(['all', 'batch', 'custom']).optional().default('all'),
  batchId: z.number().int().positive().nullable().optional(),
  contactIds: z.array(z.number().int().positive()).optional().default([]),
});

const testSendSchema = z.object({
  to: z.string().trim().email('Valid test recipient email required'),
  senderName: z.string().trim().max(120).optional().default(''),
  subject: z.string().trim().min(1).max(300),
  htmlBody: z.string().max(250000).default(''),
  sampleContact: z.record(z.string(), z.any()).optional().default({}),
});

async function resolveSelectedContacts(userId, { selectionMode = 'all', batchId = null, contactIds = [] }) {
  if (selectionMode === 'batch') {
    if (!batchId) return [];
    return db.all(
      `SELECT c.* FROM contacts c WHERE c.user_id = $1 AND c.batch_id = $2 ORDER BY c.id ASC`,
      [userId, Number(batchId)],
    );
  }
  if (selectionMode === 'custom') {
    if (!contactIds.length) return [];
    const safeIds = contactIds.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 50000);
    if (!safeIds.length) return [];
    // Chunk IN queries to stay comfortably below SQLite's bind limit
    const collected = [];
    for (let i = 0; i < safeIds.length; i += 400) {
      const chunk = safeIds.slice(i, i + 400);
      const placeholders = chunk.map((_, idx) => `$${idx + 2}`).join(',');
      const rows = await db.all(
        `SELECT * FROM contacts WHERE user_id = $1 AND id IN (${placeholders}) ORDER BY id ASC`,
        [userId, ...chunk],
      );
      collected.push(...rows);
    }
    return collected;
  }
  return db.all('SELECT * FROM contacts WHERE user_id = $1 ORDER BY id ASC', [userId]);
}

async function populateCampaignRecipients(campaignId, userId, contacts) {
  const suppressedRows = await db.all('SELECT email, reason FROM suppression_list WHERE user_id = $1', [
    userId,
  ]);
  const suppressedMap = new Map(suppressedRows.map((r) => [r.email, r.reason]));
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    for (const c of contacts) {
      const idempotencyKey = `${campaignId}:${c.email}`;
      const supReason = suppressedMap.get(c.email);
      const status = supReason ? 'skipped' : 'pending';
      const lastError = supReason ? `Skipped: on suppression list (${supReason})` : null;

      await tx.run(
        `INSERT INTO campaign_recipients (
           campaign_id, contact_id, email, name, company, custom_fields,
           idempotency_key, status, last_error, created_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          campaignId,
          c.id,
          c.email,
          c.name || '',
          c.company || '',
          c.custom_fields || {},
          idempotencyKey,
          status,
          lastError,
          now,
        ],
      );
    }
  });

  return recalculateCampaignCounts(campaignId);
}

// List campaigns
router.get('/', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    const params = [userId];
    let idx = 2;
    let where = 'WHERE user_id = $1';
    if (status) {
      where += ` AND status = $${idx++}`;
      params.push(status);
    }
    if (search) {
      where += ` AND (LOWER(name) LIKE $${idx} OR LOWER(subject) LIKE $${idx})`;
      params.push(`%${search}%`);
    }

    const campaigns = await db.all(
      `SELECT id, name, sender_name, sender_email, subject, status, pause_reason,
              delay_ms, max_per_minute, max_retries, opt_in_confirmed,
              total_recipients, sent_count, failed_count, pending_count, skipped_count, cancelled_count,
              started_at, completed_at, created_at, updated_at
       FROM campaigns ${where}
       ORDER BY created_at DESC`,
      params,
    );

    return res.json({ campaigns });
  } catch (err) {
    return next(err);
  }
});

// Send a real test email via connected Gmail OAuth account
router.post('/test-send', async (req, res, next) => {
  try {
    const parsed = testSendSchema.parse(req.body);
    const gmailStatus = await getGmailStatus(req.user.id);
    if (!gmailStatus.configured) {
      return res.status(400).json({
        error: 'Google OAuth credentials are not configured on the server.',
        code: 'OAUTH_NOT_CONFIGURED',
      });
    }
    if (!gmailStatus.connected) {
      return res.status(400).json({
        error: 'Connect your Gmail account in Settings before sending a test email.',
        code: 'GMAIL_NOT_CONNECTED',
      });
    }

    const settings = await db.get('SELECT * FROM user_settings WHERE user_id = $1', [req.user.id]);
    const cleanHtml = sanitizeEmailHtml(parsed.htmlBody);
    const sample = {
      name: parsed.sampleContact.name || 'Alex Rivera',
      email: parsed.sampleContact.email || parsed.to,
      company: parsed.sampleContact.company || 'Northstar Labs',
      custom_fields: parsed.sampleContact.custom_fields || parsed.sampleContact.customFields || {},
    };

    const renderedSubject = `[TEST] ${renderTemplate(parsed.subject, sample)}`;
    const renderedBody = renderTemplate(cleanHtml, sample, { escapeValues: true });
    const fullHtml = wrapEmailHtml({
      bodyHtml: renderedBody,
      unsubscribeUrl: `${config.appUrl}`,
      unsubscribeText: settings?.unsubscribe_text || 'Unsubscribe (test preview link)',
      physicalAddress: settings?.physical_address || '',
      senderLabel: parsed.senderName || gmailStatus.name || gmailStatus.email,
    });
    const fullText = `${htmlToPlainText(renderedBody)}\n\n---\n(This is a test email sent from Sendcraft.)`;

    const result = await sendSingleGmailMessage({
      userId: req.user.id,
      fromName: parsed.senderName || settings?.default_sender_name || gmailStatus.name || '',
      toEmail: parsed.to,
      subject: renderedSubject,
      html: fullHtml,
      text: fullText,
    });

    return res.json({ ok: true, ...result });
  } catch (err) {
    return next(err);
  }
});

// Create campaign (draft)
router.post('/', async (req, res, next) => {
  try {
    const parsed = campaignSchema.parse(req.body);
    const userId = req.user.id;
    const settings = await db.get('SELECT * FROM user_settings WHERE user_id = $1', [userId]);
    const gmailConn = await db.get('SELECT email FROM gmail_connections WHERE user_id = $1', [userId]);

    const cleanHtml = sanitizeEmailHtml(parsed.htmlBody);
    const textBody = htmlToPlainText(cleanHtml);
    const now = new Date().toISOString();

    const insertRes = await db.run(
      `INSERT INTO campaigns (
         user_id, name, sender_name, sender_email, subject, html_body, text_body,
         status, delay_ms, max_per_minute, max_retries, opt_in_confirmed, opt_in_confirmed_at,
         created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8, $9, $10, $11, $12, $13, $13)
       RETURNING *`,
      [
        userId,
        parsed.name,
        parsed.senderName || settings?.default_sender_name || '',
        gmailConn?.email || '',
        parsed.subject,
        cleanHtml,
        textBody,
        parsed.delayMs ?? Number(settings?.default_delay_ms || config.queue.defaultDelayMs),
        parsed.maxPerMinute ?? Number(settings?.default_max_per_minute || config.queue.defaultMaxPerMinute),
        parsed.maxRetries ?? Number(settings?.default_max_retries || config.queue.defaultMaxRetries),
        parsed.optInConfirmed,
        parsed.optInConfirmed ? now : null,
        now,
      ],
    );

    const campaign = insertRes.rows[0];
    const selectedContacts = await resolveSelectedContacts(userId, parsed);
    if (selectedContacts.length > 0) {
      await populateCampaignRecipients(campaign.id, userId, selectedContacts);
    }

    const fresh = await db.get('SELECT * FROM campaigns WHERE id = $1', [campaign.id]);
    emitUserEvent(userId, 'campaign:updated', { campaignId: campaign.id, status: fresh.status });
    return res.status(201).json({ campaign: fresh });
  } catch (err) {
    return next(err);
  }
});

// Get campaign detail
router.get('/:id', async (req, res, next) => {
  try {
    const campaign = await db.get(
      'SELECT * FROM campaigns WHERE id = $1 AND user_id = $2',
      [Number(req.params.id), req.user.id],
    );
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    const events = await db.all(
      'SELECT * FROM campaign_events WHERE campaign_id = $1 ORDER BY created_at DESC LIMIT 50',
      [campaign.id],
    );
    return res.json({ campaign, events });
  } catch (err) {
    return next(err);
  }
});

// Get paginated campaign recipients
router.get('/:id/recipients', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const own = await db.get('SELECT id FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!own) return res.status(404).json({ error: 'Campaign not found.' });

    const status = String(req.query.status || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const offset = (page - 1) * limit;

    const params = [campaignId];
    let idx = 2;
    let where = 'WHERE campaign_id = $1';
    if (status) {
      where += ` AND status = $${idx++}`;
      params.push(status);
    }
    if (search) {
      where += ` AND (LOWER(email) LIKE $${idx} OR LOWER(name) LIKE $${idx} OR LOWER(company) LIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    const totalRow = await db.get(
      `SELECT COUNT(*) AS count FROM campaign_recipients ${where}`,
      params,
    );
    const recipients = await db.all(
      `SELECT * FROM campaign_recipients ${where} ORDER BY id ASC LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset],
    );

    return res.json({ recipients, total: Number(totalRow?.count || 0), page, limit });
  } catch (err) {
    return next(err);
  }
});

// Launch campaign into background queue
router.post('/:id/launch', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const userId = req.user.id;
    const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      userId,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    if (campaign.status !== 'draft') {
      return res.status(400).json({ error: `Cannot launch campaign in status "${campaign.status}".` });
    }

    const optInConfirmed = Boolean(req.body?.optInConfirmed || campaign.opt_in_confirmed);
    if (!optInConfirmed) {
      return res.status(400).json({
        error: 'You must confirm all recipients have opted in or have a valid lawful basis before sending.',
        code: 'OPT_IN_REQUIRED',
      });
    }

    const gmailStatus = await getGmailStatus(userId);
    if (!gmailStatus.configured || !gmailStatus.connected) {
      return res.status(400).json({
        error: 'Connect your Gmail account via Google OAuth 2.0 before launching a campaign.',
        code: gmailStatus.configured ? 'GMAIL_NOT_CONNECTED' : 'OAUTH_NOT_CONFIGURED',
      });
    }

    // Ensure recipients are populated if draft was created without selection
    let counts = await recalculateCampaignCounts(campaignId);
    if (counts.total === 0 && req.body?.selectionMode) {
      const contacts = await resolveSelectedContacts(userId, req.body);
      counts = await populateCampaignRecipients(campaignId, userId, contacts);
    }

    if (counts.pending === 0) {
      return res.status(400).json({
        error: 'No eligible non-suppressed recipients remain to send.',
      });
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE campaigns SET
         status = 'queued',
         sender_email = $1,
         opt_in_confirmed = $2,
         opt_in_confirmed_at = COALESCE(opt_in_confirmed_at, $3),
         pause_reason = NULL,
         updated_at = $3
       WHERE id = $4`,
      [gmailStatus.email, true, now, campaignId],
    );

    await logCampaignEvent(
      campaignId,
      'info',
      'campaign_queued',
      `Queued ${counts.pending} eligible recipient(s) (${counts.skipped} suppressed skipped).`,
    );

    emitUserEvent(userId, 'campaign:updated', { campaignId, status: 'queued', ...counts });
    emitUserEvent(userId, 'dashboard:updated', {});
    triggerQueueNow();

    const fresh = await db.get('SELECT * FROM campaigns WHERE id = $1', [campaignId]);
    return res.json({ campaign: fresh });
  } catch (err) {
    return next(err);
  }
});

// Pause
router.post('/:id/pause', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    if (!['queued', 'sending'].includes(campaign.status)) {
      return res.status(400).json({ error: 'Only active or queued campaigns can be paused.' });
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE campaigns SET status = 'paused', pause_reason = 'Paused manually by user.', updated_at = $1 WHERE id = $2`,
      [now, campaignId],
    );
    await logCampaignEvent(campaignId, 'info', 'campaign_paused', 'Paused manually by user.');
    emitUserEvent(req.user.id, 'campaign:updated', { campaignId, status: 'paused' });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Resume
router.post('/:id/resume', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    if (campaign.status !== 'paused') {
      return res.status(400).json({ error: 'Only paused campaigns can be resumed.' });
    }

    const gmailStatus = await getGmailStatus(req.user.id);
    if (!gmailStatus.connected) {
      return res.status(400).json({ error: 'Connect Gmail in Settings before resuming.' });
    }

    const now = new Date().toISOString();
    // Clear past backoff timers so pending recipients can resume cleanly
    await db.run(
      `UPDATE campaign_recipients SET next_retry_at = NULL, updated_at = $1 WHERE campaign_id = $2 AND status = 'pending'`,
      [now, campaignId],
    );
    await db.run(
      `UPDATE campaigns SET status = 'queued', pause_reason = NULL, updated_at = $1 WHERE id = $2`,
      [now, campaignId],
    );
    await logCampaignEvent(campaignId, 'info', 'campaign_resumed', 'Campaign resumed.');
    emitUserEvent(req.user.id, 'campaign:updated', { campaignId, status: 'queued' });
    triggerQueueNow();
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Cancel
router.post('/:id/cancel', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    if (!['queued', 'sending', 'paused', 'draft'].includes(campaign.status)) {
      return res.status(400).json({ error: 'Campaign is already finished.' });
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE campaign_recipients SET status = 'cancelled', next_retry_at = NULL, updated_at = $1
       WHERE campaign_id = $2 AND status = 'pending'`,
      [now, campaignId],
    );
    await db.run(
      `UPDATE campaigns SET status = 'cancelled', pause_reason = NULL, completed_at = $1, updated_at = $1 WHERE id = $2`,
      [now, campaignId],
    );
    const counts = await recalculateCampaignCounts(campaignId);
    await logCampaignEvent(campaignId, 'warning', 'campaign_cancelled', 'Campaign cancelled by user.');
    emitUserEvent(req.user.id, 'campaign:updated', { campaignId, status: 'cancelled', ...counts });
    emitUserEvent(req.user.id, 'dashboard:updated', {});
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Retry failed recipients safely (never re-queues sent emails!)
router.post('/:id/retry-failed', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    const gmailStatus = await getGmailStatus(req.user.id);
    if (!gmailStatus.connected) {
      return res.status(400).json({ error: 'Connect Gmail in Settings before retrying.' });
    }

    const now = new Date().toISOString();
    const resUpd = await db.run(
      `UPDATE campaign_recipients
       SET status = 'pending', next_retry_at = NULL, last_error = 'Queued for manual retry', updated_at = $1
       WHERE campaign_id = $2 AND status = 'failed'`,
      [now, campaignId],
    );

    if (resUpd.changes === 0) {
      return res.status(400).json({ error: 'No failed recipients to retry.' });
    }

    await db.run(
      `UPDATE campaigns SET status = 'queued', pause_reason = NULL, completed_at = NULL, updated_at = $1 WHERE id = $2`,
      [now, campaignId],
    );
    const counts = await recalculateCampaignCounts(campaignId);
    await logCampaignEvent(
      campaignId,
      'info',
      'manual_retry',
      `Re-queued ${resUpd.changes} failed recipient(s). Sent emails untouched.`,
    );
    emitUserEvent(req.user.id, 'campaign:updated', { campaignId, status: 'queued', ...counts });
    triggerQueueNow();
    return res.json({ requeued: resUpd.changes });
  } catch (err) {
    return next(err);
  }
});

// Export CSV (sent | failed | all)
router.get('/:id/export', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT id, name FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    const type = String(req.query.type || 'all').toLowerCase();
    let where = 'WHERE campaign_id = $1';
    if (type === 'sent') where += ` AND status = 'sent'`;
    if (type === 'failed') where += ` AND status = 'failed'`;

    const rows = await db.all(
      `SELECT email, name, company, status, attempts, gmail_message_id, last_error, sent_at
       FROM campaign_recipients ${where} ORDER BY id ASC`,
      [campaignId],
    );

    const csv = buildCsv(
      ['Email', 'Name', 'Company', 'Status', 'Attempts', 'Gmail Message ID', 'Error / Details', 'Sent At'],
      rows.map((r) => [
        r.email,
        r.name,
        r.company,
        r.status,
        r.attempts,
        r.gmail_message_id || '',
        r.last_error || '',
        r.sent_at || '',
      ]),
    );

    const safeName = campaign.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'campaign';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${type}.csv"`);
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

// Downloadable / printable campaign report (HTML or JSON)
router.get('/:id/report', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });

    const recipients = await db.all(
      `SELECT email, name, company, status, attempts, gmail_message_id, last_error, sent_at
       FROM campaign_recipients WHERE campaign_id = $1 ORDER BY id ASC`,
      [campaignId],
    );
    const events = await db.all(
      `SELECT level, event_type, message, created_at FROM campaign_events WHERE campaign_id = $1 ORDER BY created_at ASC`,
      [campaignId],
    );

    if (String(req.query.format || 'html') === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="campaign-${campaignId}-report.json"`);
      return res.json({ campaign, recipients, events });
    }

    const rowsHtml = recipients
      .slice(0, 2000)
      .map(
        (r) => `<tr>
          <td>${escapeHtml(r.email)}</td>
          <td>${escapeHtml(r.name || '—')}</td>
          <td>${escapeHtml(r.company || '—')}</td>
          <td><span class="pill ${escapeHtml(r.status)}">${escapeHtml(r.status)}</span></td>
          <td>${escapeHtml(r.attempts)}</td>
          <td>${escapeHtml(r.sent_at || '—')}</td>
          <td>${escapeHtml(r.last_error || r.gmail_message_id || '—')}</td>
        </tr>`,
      )
      .join('');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Campaign Report — ${escapeHtml(campaign.name)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; margin: 32px; background: #f8fafc; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 24px; margin-bottom: 20px; }
    h1 { margin: 0 0 6px; font-size: 22px; }
    .sub { color: #64748b; font-size: 13px; margin: 0; }
    .stats { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin-top: 18px; }
    .stat { background: #f8fafc; border-radius: 10px; padding: 12px; text-align: center; }
    .stat .label { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 600; }
    .stat .val { font-size: 22px; font-weight: 700; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #f1f5f9; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #64748b; }
    .pill { padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
    .sent { background: #dcfce7; color: #166534; }
    .failed { background: #ffe4e6; color: #9f1239; }
    .pending, .sending { background: #e0e7ff; color: #3730a3; }
    .skipped, .cancelled { background: #fef3c7; color: #92400e; }
    @media print { body { background: #fff; margin: 12px; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <div>
        <h1>${escapeHtml(campaign.name)}</h1>
        <p class="sub">Subject: ${escapeHtml(campaign.subject)} · Status: ${escapeHtml(campaign.status)} · Created: ${escapeHtml(campaign.created_at)}</p>
      </div>
      <button class="no-print" onclick="window.print()" style="padding:8px 14px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;">Print / Save PDF</button>
    </div>
    <div class="stats">
      <div class="stat"><div class="label">Total</div><div class="val">${campaign.total_recipients}</div></div>
      <div class="stat"><div class="label">Sent</div><div class="val" style="color:#059669">${campaign.sent_count}</div></div>
      <div class="stat"><div class="label">Failed</div><div class="val" style="color:#e11d48">${campaign.failed_count}</div></div>
      <div class="stat"><div class="label">Pending</div><div class="val" style="color:#4f46e5">${campaign.pending_count}</div></div>
      <div class="stat"><div class="label">Suppressed</div><div class="val" style="color:#d97706">${campaign.skipped_count}</div></div>
    </div>
  </div>
  <div class="card">
    <h2 style="margin:0 0 12px;font-size:15px;">Recipient Delivery Details</h2>
    <table>
      <thead><tr><th>Email</th><th>Name</th><th>Company</th><th>Status</th><th>Attempts</th><th>Sent At</th><th>Details</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    return next(err);
  }
});

// Delete campaign (disallowed while actively sending)
router.delete('/:id', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const campaign = await db.get('SELECT status FROM campaigns WHERE id = $1 AND user_id = $2', [
      campaignId,
      req.user.id,
    ]);
    if (!campaign) return res.status(404).json({ error: 'Campaign not found.' });
    if (['queued', 'sending'].includes(campaign.status)) {
      return res.status(400).json({ error: 'Pause or cancel the campaign before deleting.' });
    }

    await db.run('DELETE FROM campaigns WHERE id = $1 AND user_id = $2', [campaignId, req.user.id]);
    emitUserEvent(req.user.id, 'campaign:updated', { campaignId, deleted: true });
    emitUserEvent(req.user.id, 'dashboard:updated', {});
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
