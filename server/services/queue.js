import crypto from 'node:crypto';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { signUnsubscribeToken } from '../utils/crypto.js';
import { htmlToPlainText, renderTemplate, wrapEmailHtml } from '../utils/email.js';
import { classifyGmailError, getSentTodayCount, sendSingleGmailMessage } from './gmail.js';
import { emitUserEvent } from './events.js';

let workerTimer = null;
let ticking = false;
const activeCampaignLoops = new Set();
const sendTimestampsByUser = new Map(); // Sliding window for per-minute rate limit

export async function recalculateCampaignCounts(campaignId) {
  const counts = await db.all(
    `SELECT status, COUNT(*) AS cnt FROM campaign_recipients WHERE campaign_id = $1 GROUP BY status`,
    [campaignId],
  );

  const map = { pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0, cancelled: 0 };
  for (const row of counts) {
    map[row.status] = Number(row.cnt || 0);
  }
  const total = map.pending + map.sending + map.sent + map.failed + map.skipped + map.cancelled;

  await db.run(
    `UPDATE campaigns SET
       total_recipients = $1,
       sent_count = $2,
       failed_count = $3,
       pending_count = $4,
       skipped_count = $5,
       cancelled_count = $6,
       updated_at = $7
     WHERE id = $8`,
    [
      total,
      map.sent,
      map.failed,
      map.pending + map.sending,
      map.skipped,
      map.cancelled,
      new Date().toISOString(),
      campaignId,
    ],
  );

  return { total, ...map };
}

export async function logCampaignEvent(campaignId, level, eventType, message, meta = {}) {
  await db.run(
    `INSERT INTO campaign_events (campaign_id, level, event_type, message, meta, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [campaignId, level, eventType, message, meta, new Date().toISOString()],
  );
}

function canSendInRateWindow(userId, maxPerMinute) {
  const now = Date.now();
  const windowStart = now - 60 * 1000;
  const key = String(userId);
  const timestamps = (sendTimestampsByUser.get(key) || []).filter((ts) => ts > windowStart);
  sendTimestampsByUser.set(key, timestamps);
  return timestamps.length < Math.max(1, Number(maxPerMinute || config.queue.defaultMaxPerMinute));
}

function recordSendTimestamp(userId) {
  const key = String(userId);
  const list = sendTimestampsByUser.get(key) || [];
  list.push(Date.now());
  sendTimestampsByUser.set(key, list);
}

export function computePacingDelayMs({
  delayMs,
  maxPerMinute,
  sentInBatch = 0,
  batchSize = config.queue.batchSize,
  batchCooldownMs = config.queue.batchCooldownMs,
  random = Math.random,
}) {
  const safeMaxPerMinute = Math.max(1, Number(maxPerMinute || config.queue.defaultMaxPerMinute));
  const minSpacingFromRate = Math.ceil(60000 / safeMaxPerMinute);
  const configuredDelay = Math.max(250, Number(delayMs || config.queue.defaultDelayMs));
  // Spread sends evenly across the minute so low delayMs + low maxPerMinute never bursts
  const effectiveDelay = Math.max(configuredDelay, minSpacingFromRate);
  const jitter = Math.floor(effectiveDelay * random() * 0.25);

  const shouldCooldown = batchCooldownMs > 0 && batchSize > 0 && sentInBatch > 0 && sentInBatch % batchSize === 0;
  const cooldownMs = shouldCooldown ? batchCooldownMs + Math.floor(batchCooldownMs * random() * 0.15) : 0;

  return {
    effectiveDelay,
    jitter,
    shouldCooldown,
    cooldownMs,
    totalWaitMs: shouldCooldown ? Math.max(effectiveDelay + jitter, cooldownMs) : effectiveDelay + jitter,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Sleep in short slices so Pause/Cancel takes effect within ~2s even during long delays or batch cooldowns
async function sleepInterruptible(ms, campaignId) {
  const deadline = Date.now() + Math.max(0, ms);
  while (Date.now() < deadline) {
    const remaining = deadline - Date.now();
    await sleep(Math.min(2000, remaining));
    if (Date.now() >= deadline) break;
    const row = await db.get('SELECT status FROM campaigns WHERE id = $1', [campaignId]);
    if (!row || !['queued', 'sending'].includes(row.status)) {
      return false;
    }
  }
  return true;
}

async function finalizeCampaignIfDone(campaign) {
  const counts = await recalculateCampaignCounts(campaign.id);
  const remaining = counts.pending + counts.sending;
  if (remaining > 0) return false;

  const finalStatus =
    counts.failed > 0 && counts.sent === 0
      ? 'failed'
      : counts.failed > 0
        ? 'completed_with_errors'
        : 'completed';

  const now = new Date().toISOString();
  await db.run(
    `UPDATE campaigns SET status = $1, pause_reason = NULL, completed_at = $2, updated_at = $2 WHERE id = $3`,
    [finalStatus, now, campaign.id],
  );
  await logCampaignEvent(
    campaign.id,
    counts.failed > 0 ? 'warning' : 'info',
    'campaign_finished',
    `Campaign finished: ${counts.sent} sent, ${counts.failed} failed, ${counts.skipped} suppressed.`,
  );
  emitUserEvent(campaign.user_id, 'campaign:updated', { campaignId: campaign.id, status: finalStatus, ...counts });
  emitUserEvent(campaign.user_id, 'dashboard:updated', {});
  return true;
}

async function pauseCampaign(campaign, reason, markNeedsReconnect = false) {
  const now = new Date().toISOString();
  await db.run(
    `UPDATE campaigns SET status = 'paused', pause_reason = $1, updated_at = $2 WHERE id = $3`,
    [reason, now, campaign.id],
  );
  if (markNeedsReconnect) {
    await db.run(
      `UPDATE gmail_connections SET needs_reconnect = $1, last_error = $2, updated_at = $3 WHERE user_id = $4`,
      [true, reason, now, campaign.user_id],
    );
    emitUserEvent(campaign.user_id, 'gmail:updated', { needsReconnect: true });
  }
  await logCampaignEvent(campaign.id, 'warning', 'campaign_paused', reason);
  emitUserEvent(campaign.user_id, 'campaign:updated', {
    campaignId: campaign.id,
    status: 'paused',
    pauseReason: reason,
  });
  emitUserEvent(campaign.user_id, 'dashboard:updated', {});
}

// Atomically claim the next due pending recipient so no two workers can ever duplicate a send
async function claimNextRecipient(campaignId) {
  const now = new Date().toISOString();
  return db.transaction(async (tx) => {
    const candidate = await tx.get(
      `SELECT * FROM campaign_recipients
       WHERE campaign_id = $1
         AND status = 'pending'
         AND (next_retry_at IS NULL OR next_retry_at <= $2)
       ORDER BY id ASC
       LIMIT 1`,
      [campaignId, now],
    );
    if (!candidate) return null;

    const rfcMessageId =
      candidate.rfc_message_id || `<sc-${campaignId}-${candidate.id}-${crypto.randomUUID().slice(0, 8)}@sendcraft.local>`;

    const updated = await tx.run(
      `UPDATE campaign_recipients
       SET status = 'sending',
           attempts = attempts + 1,
           rfc_message_id = $1,
           updated_at = $2
       WHERE id = $3 AND status = 'pending'`,
      [rfcMessageId, now, candidate.id],
    );
    if (updated.changes === 0) return null;

    return { ...candidate, attempts: Number(candidate.attempts || 0) + 1, rfc_message_id: rfcMessageId };
  });
}

async function processCampaign(campaignId) {
  if (activeCampaignLoops.has(campaignId)) return;
  activeCampaignLoops.add(campaignId);
  let sentInRun = 0;

  try {
    while (true) {
      const campaign = await db.get('SELECT * FROM campaigns WHERE id = $1', [campaignId]);
      if (!campaign || !['queued', 'sending'].includes(campaign.status)) {
        break;
      }

      if (campaign.status === 'queued') {
        const now = new Date().toISOString();
        await db.run(
          `UPDATE campaigns SET status = 'sending', started_at = COALESCE(started_at, $1), updated_at = $1 WHERE id = $2`,
          [now, campaign.id],
        );
        emitUserEvent(campaign.user_id, 'campaign:updated', { campaignId: campaign.id, status: 'sending' });
      }

      // Enforce daily sending quota per user before claiming the next recipient
      const settings = await db.get('SELECT * FROM user_settings WHERE user_id = $1', [campaign.user_id]);
      const dailyLimit = Number(settings?.default_daily_limit || config.queue.defaultDailyLimit);
      const sentToday = await getSentTodayCount(campaign.user_id);
      if (sentToday >= dailyLimit) {
        await pauseCampaign(
          campaign,
          `Daily sending limit (${dailyLimit}) reached. Resume tomorrow or increase your cap in Settings.`,
        );
        break;
      }

      // Per-minute sliding window throttle
      if (!canSendInRateWindow(campaign.user_id, campaign.max_per_minute)) {
        await sleep(2000);
        continue;
      }

      const recipient = await claimNextRecipient(campaign.id);
      if (!recipient) {
        const finished = await finalizeCampaignIfDone(campaign);
        if (finished) break;
        // Remaining pending items are waiting for retry backoff — exit loop and let poller pick up when due
        break;
      }

      // Check suppression list right before sending (handles mid-campaign unsubscribes!)
      const suppressed = await db.get(
        'SELECT reason FROM suppression_list WHERE user_id = $1 AND email = $2',
        [campaign.user_id, recipient.email],
      );
      if (suppressed) {
        await db.run(
          `UPDATE campaign_recipients SET status = 'skipped', last_error = $1, updated_at = $2 WHERE id = $3`,
          [`Skipped: on suppression list (${suppressed.reason})`, new Date().toISOString(), recipient.id],
        );
        const counts = await recalculateCampaignCounts(campaign.id);
        emitUserEvent(campaign.user_id, 'recipient:updated', { campaignId: campaign.id, recipientId: recipient.id, status: 'skipped' });
        emitUserEvent(campaign.user_id, 'campaign:updated', { campaignId: campaign.id, ...counts });
        continue;
      }

      // Build personalized email with compliance footer & one-click unsubscribe link
      const unsubToken = signUnsubscribeToken({
        userId: campaign.user_id,
        email: recipient.email,
        campaignId: campaign.id,
      });
      const unsubscribeUrl = `${config.apiBaseUrl}/unsubscribe/${encodeURIComponent(unsubToken)}`;
      const personalizedSubject = renderTemplate(campaign.subject, recipient, { escapeValues: false });
      const personalizedBodyHtml = renderTemplate(campaign.html_body, recipient, { escapeValues: true });
      const fullHtml = wrapEmailHtml({
        bodyHtml: personalizedBodyHtml,
        unsubscribeUrl,
        unsubscribeText: settings?.unsubscribe_text || 'Unsubscribe from future emails',
        physicalAddress: settings?.physical_address || '',
        senderLabel: campaign.sender_name || campaign.sender_email || 'our team',
      });
      const fullText = `${htmlToPlainText(personalizedBodyHtml)}\n\n---\n${settings?.unsubscribe_text || 'Unsubscribe'}: ${unsubscribeUrl}`;

      try {
        const result = await sendSingleGmailMessage({
          userId: campaign.user_id,
          fromName: campaign.sender_name,
          toEmail: recipient.email,
          subject: personalizedSubject,
          html: fullHtml,
          text: fullText,
          messageId: recipient.rfc_message_id,
          unsubscribeUrl,
        });

        recordSendTimestamp(campaign.user_id);
        sentInRun += 1;
        const sentAt = new Date().toISOString();
        await db.run(
          `UPDATE campaign_recipients
           SET status = 'sent',
               gmail_message_id = $1,
               gmail_thread_id = $2,
               last_error = NULL,
               next_retry_at = NULL,
               sent_at = $3,
               updated_at = $3
           WHERE id = $4`,
          [result.gmailMessageId, result.gmailThreadId, sentAt, recipient.id],
        );

        const counts = await recalculateCampaignCounts(campaign.id);
        emitUserEvent(campaign.user_id, 'recipient:updated', {
          campaignId: campaign.id,
          recipientId: recipient.id,
          status: 'sent',
        });
        emitUserEvent(campaign.user_id, 'campaign:updated', { campaignId: campaign.id, ...counts });
        emitUserEvent(campaign.user_id, 'dashboard:updated', {});
      } catch (err) {
        const classified = classifyGmailError(err);
        const nowIso = new Date().toISOString();

        if (classified.pauseCampaign) {
          // Put recipient safely back to pending so it will be sent after resume/reconnect
          const retryDelayMs = classified.retryAfterSeconds
            ? classified.retryAfterSeconds * 1000
            : 0;
          const nextRetryAt = retryDelayMs > 0 ? new Date(Date.now() + retryDelayMs).toISOString() : null;
          await db.run(
            `UPDATE campaign_recipients
             SET status = 'pending',
                 last_error = $1,
                 next_retry_at = $2,
                 attempts = CASE WHEN attempts > 0 THEN attempts - 1 ELSE 0 END,
                 updated_at = $3
             WHERE id = $4`,
            [classified.message, nextRetryAt, nowIso, recipient.id],
          );
          await recalculateCampaignCounts(campaign.id);
          await pauseCampaign(campaign, classified.message, classified.kind === 'auth');
          break;
        }

        if (classified.retryable && recipient.attempts <= Number(campaign.max_retries || 0)) {
          // Exponential backoff: 30s, 2m, 8m, 32m...
          const backoffMs = Math.min(30 * 60 * 1000, 30 * 1000 * Math.pow(4, Math.max(0, recipient.attempts - 1)));
          const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
          await db.run(
            `UPDATE campaign_recipients
             SET status = 'pending', last_error = $1, next_retry_at = $2, updated_at = $3
             WHERE id = $4`,
            [`Retry scheduled: ${classified.message}`, nextRetryAt, nowIso, recipient.id],
          );
          await logCampaignEvent(
            campaign.id,
            'warning',
            'recipient_retry',
            `Temporary failure for ${recipient.email} (attempt ${recipient.attempts}): ${classified.message}`,
          );
        } else {
          await db.run(
            `UPDATE campaign_recipients
             SET status = 'failed', last_error = $1, next_retry_at = NULL, updated_at = $2
             WHERE id = $3`,
            [classified.message, nowIso, recipient.id],
          );

          // Automatically suppress hard bounces so we never keep emailing dead mailboxes
          if (classified.kind === 'bounce') {
            await db.run(
              `INSERT INTO suppression_list (user_id, email, reason, notes, created_at)
               VALUES ($1, $2, 'bounced', $3, $4)
               ON CONFLICT (user_id, email) DO NOTHING`,
              [campaign.user_id, recipient.email, classified.message.slice(0, 240), nowIso],
            );
            emitUserEvent(campaign.user_id, 'contacts:updated', {});
          }
        }

        const counts = await recalculateCampaignCounts(campaign.id);
        emitUserEvent(campaign.user_id, 'recipient:updated', {
          campaignId: campaign.id,
          recipientId: recipient.id,
          status: classified.retryable ? 'pending' : 'failed',
        });
        emitUserEvent(campaign.user_id, 'campaign:updated', { campaignId: campaign.id, ...counts });
        emitUserEvent(campaign.user_id, 'dashboard:updated', {});
      }

      // Check if any recipients remain before waiting; avoids trailing delay after final email
      const remainingRow = await db.get(
        `SELECT COUNT(*) AS cnt FROM campaign_recipients WHERE campaign_id = $1 AND status = 'pending'`,
        [campaign.id],
      );
      if (Number(remainingRow?.cnt || 0) === 0) {
        const freshCampaign = await db.get('SELECT * FROM campaigns WHERE id = $1', [campaign.id]);
        if (freshCampaign) await finalizeCampaignIfDone(freshCampaign);
        break;
      }

      // Smooth human-like pacing (honors both delay_ms and max_per_minute spacing) + batch cooldown
      const pacing = computePacingDelayMs({
        delayMs: campaign.delay_ms,
        maxPerMinute: campaign.max_per_minute,
        sentInBatch: sentInRun,
        batchSize: config.queue.batchSize,
        batchCooldownMs: config.queue.batchCooldownMs,
      });

      if (pacing.shouldCooldown) {
        const waitSeconds = Math.round(pacing.totalWaitMs / 1000);
        await logCampaignEvent(
          campaign.id,
          'info',
          'batch_cooldown',
          `Batch cooldown: pausing ~${waitSeconds}s after ${sentInRun} email(s) to protect Gmail sending limits.`,
        );
        emitUserEvent(campaign.user_id, 'queue:event', {
          campaignId: campaign.id,
          type: 'batch_cooldown',
          waitSeconds,
        });
      }

      const shouldContinue = await sleepInterruptible(pacing.totalWaitMs, campaign.id);
      if (!shouldContinue) break;
    }
  } catch (err) {
    console.error(`[queue] Unexpected error in campaign ${campaignId}:`, err);
  } finally {
    activeCampaignLoops.delete(campaignId);
  }
}

export async function recoverInterruptedCampaigns() {
  // Any rows stuck in 'sending' without a recorded gmail_message_id when the server restarted
  // are safely paused for review/resumption rather than silently double-sent.
  const stuck = await db.all(
    `SELECT DISTINCT campaign_id FROM campaign_recipients WHERE status = 'sending' AND gmail_message_id IS NULL`,
  );
  if (stuck.length > 0) {
    const now = new Date().toISOString();
    for (const row of stuck) {
      await db.run(
        `UPDATE campaign_recipients SET status = 'pending', last_error = 'Recovered after server restart', updated_at = $1
         WHERE campaign_id = $2 AND status = 'sending' AND gmail_message_id IS NULL`,
        [now, row.campaign_id],
      );
      await db.run(
        `UPDATE campaigns SET status = 'paused', pause_reason = 'Server restarted while sending. Review status and click Resume to continue safely.', updated_at = $1
         WHERE id = $2 AND status = 'sending'`,
        [now, row.campaign_id],
      );
      await recalculateCampaignCounts(row.campaign_id);
    }
  }
}

async function pollQueue() {
  if (ticking) return;
  ticking = true;
  try {
    const active = await db.all(
      `SELECT id FROM campaigns WHERE status IN ('queued', 'sending') ORDER BY id ASC`,
    );
    for (const row of active) {
      if (!activeCampaignLoops.has(row.id)) {
        processCampaign(row.id);
      }
    }
  } catch (err) {
    console.error('[queue] Poll error:', err.message);
  } finally {
    ticking = false;
  }
}

export async function startQueueWorker() {
  await recoverInterruptedCampaigns();
  if (workerTimer) return;
  workerTimer = setInterval(pollQueue, config.queue.pollIntervalMs);
  pollQueue();
}

export function stopQueueWorker() {
  if (workerTimer) {
    clearInterval(workerTimer);
    workerTimer = null;
  }
}

export function triggerQueueNow() {
  pollQueue();
}
