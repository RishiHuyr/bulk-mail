export function formatNumber(n) {
  return new Intl.NumberFormat('en-US').format(Number(n || 0));
}

export function formatPercent(part, total) {
  if (!total || total <= 0) return '0%';
  const pct = (Number(part || 0) / Number(total)) * 100;
  return pct >= 99.95 ? '100%' : `${pct.toFixed(pct < 10 && pct > 0 ? 1 : 0)}%`;
}

export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatDateTime(value);
}

export function renderTemplatePreview(template, contact = {}) {
  const vars = {
    name: contact.name || 'Alex Rivera',
    email: contact.email || 'alex@example.com',
    company: contact.company || 'Northstar Labs',
    ...(contact.custom_fields || contact.customFields || {}),
  };

  return String(template || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)(?:\|([^}]*))?\s*\}\}/g,
    (_, key, fallback) => {
      const normalized = key.toLowerCase();
      const val = vars[normalized] ?? vars[key];
      if (val !== undefined && String(val).trim() !== '') return String(val);
      return fallback !== undefined ? fallback : '';
    },
  );
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function cn(...classes) {
  return classes.filter(Boolean).join(' ');
}

export const CAMPAIGN_STATUS_META = {
  draft: { label: 'Draft', tone: 'slate' },
  queued: { label: 'Queued', tone: 'indigo' },
  sending: { label: 'Sending', tone: 'indigo', pulse: true },
  paused: { label: 'Paused', tone: 'amber' },
  completed: { label: 'Completed', tone: 'emerald' },
  completed_with_errors: { label: 'Completed (Errors)', tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
  failed: { label: 'Failed', tone: 'rose' },
};

export const RECIPIENT_STATUS_META = {
  pending: { label: 'Pending', tone: 'slate' },
  sending: { label: 'Sending', tone: 'indigo', pulse: true },
  sent: { label: 'Sent', tone: 'emerald' },
  failed: { label: 'Failed', tone: 'rose' },
  skipped: { label: 'Suppressed', tone: 'amber' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

export const CONTACT_STATUS_META = {
  valid: { label: 'Valid', tone: 'emerald' },
  invalid: { label: 'Invalid', tone: 'rose' },
  duplicate: { label: 'Duplicate', tone: 'slate' },
  suppressed: { label: 'Suppressed', tone: 'amber' },
};

export const SENDING_PRESETS = [
  {
    id: 'ultra_safe',
    label: 'Ultra-Safe',
    hint: 'New Gmail (30s gap)',
    delayMs: 30000,
    maxPerMinute: 2,
    dailyLimit: 50,
  },
  {
    id: 'safe_gmail',
    label: 'Safe Gmail',
    hint: 'Recommended (15s gap)',
    delayMs: 15000,
    maxPerMinute: 4,
    dailyLimit: 100,
  },
  {
    id: 'workspace',
    label: 'Workspace',
    hint: 'Warmed domain (5s gap)',
    delayMs: 5000,
    maxPerMinute: 12,
    dailyLimit: 500,
  },
];

export function estimateCampaignMinutes({ recipientCount, delayMs, maxPerMinute, batchSize = 20, batchCooldownMs = 120000 }) {
  const count = Number(recipientCount || 0);
  if (count <= 0) return 0;
  const safeMaxPerMinute = Math.max(1, Number(maxPerMinute || 4));
  const effectiveDelayMs = Math.max(250, Number(delayMs || 15000), Math.ceil(60000 / safeMaxPerMinute));
  // Average jitter is ~12.5% of effective delay
  const perEmailMs = effectiveDelayMs * 1.125;
  const cooldownCount = count > batchSize ? Math.floor((count - 1) / batchSize) : 0;
  const totalMs = Math.max(0, count - 1) * perEmailMs + cooldownCount * batchCooldownMs;
  return Math.max(1, Math.ceil(totalMs / 60000));
}
