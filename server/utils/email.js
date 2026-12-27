import crypto from 'node:crypto';
import sanitizeHtml from 'sanitize-html';

const EMAIL_FORMAT_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function isValidEmail(value) {
  const email = String(value || '').trim();
  if (!email || email.length > 254) return false;
  if (email.includes('..') || /\s/.test(email)) return false;
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (!local || !domain || local.length > 64) return false;
  if (!EMAIL_FORMAT_REGEX.test(email)) return false;
  const tld = domain.split('.').pop();
  return Boolean(tld && tld.length >= 2 && /^[a-zA-Z]+$/.test(tld));
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeEmailHtml(rawHtml) {
  return sanitizeHtml(String(rawHtml || ''), {
    allowedTags: [
      'h1',
      'h2',
      'h3',
      'h4',
      'p',
      'br',
      'hr',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'strike',
      'del',
      'ul',
      'ol',
      'li',
      'blockquote',
      'a',
      'div',
      'span',
      'code',
      'pre',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      '*': ['style'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedStyles: {
      '*': {
        color: [/^#[0-9a-fA-F]{3,6}$/, /^rgb\(/],
        'background-color': [/^#[0-9a-fA-F]{3,6}$/, /^rgb\(/],
        'text-align': [/^(left|right|center|justify)$/],
        'font-weight': [/^(bold|normal|[1-9]00)$/],
        'font-size': [/^\d+(px|em|rem|%)$/],
        'margin-top': [/^\d+(px|em|rem)$/],
        'margin-bottom': [/^\d+(px|em|rem)$/],
      },
    },
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', {
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
      }),
    },
  });
}

export function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|blockquote|tr)>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n---\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderTemplate(template, contact = {}, { escapeValues = false } = {}) {
  const custom =
    contact.custom_fields && typeof contact.custom_fields === 'object'
      ? contact.custom_fields
      : contact.customFields && typeof contact.customFields === 'object'
        ? contact.customFields
        : {};

  const vars = {};
  for (const [k, v] of Object.entries(custom)) {
    vars[k.toLowerCase()] = String(v ?? '');
  }
  vars.name = String(contact.name ?? '').trim();
  vars.email = String(contact.email ?? '').trim();
  vars.company = String(contact.company ?? '').trim();

  return String(template || '').replace(
    /\{\{\s*([a-zA-Z0-9_]+)(?:\|([^}]*))?\s*\}\}/g,
    (_, rawKey, fallback) => {
      const key = rawKey.toLowerCase();
      const val = vars[key];
      const finalVal = val !== undefined && val !== '' ? val : fallback !== undefined ? fallback : '';
      return escapeValues ? escapeHtml(finalVal) : finalVal;
    },
  );
}

export function wrapEmailHtml({ bodyHtml, unsubscribeUrl, unsubscribeText, physicalAddress, senderLabel }) {
  const safeSender = escapeHtml(senderLabel || 'our team');
  const safeAddress = physicalAddress ? `<p style="margin:4px 0 0;">${escapeHtml(physicalAddress)}</p>` : '';
  const safeUnsubLabel = escapeHtml(unsubscribeText || 'Unsubscribe from future emails');
  const safeUnsubUrl = escapeHtml(unsubscribeUrl || '#');

  const footer = unsubscribeUrl
    ? `<hr style="border:none;border-top:1px solid #e2e8f0;margin:28px 0 18px;" />
<div style="font-size:12px;line-height:1.6;color:#64748b;text-align:center;">
  <p style="margin:0;">You received this email because you opted in to updates from ${safeSender}.</p>
  ${safeAddress}
  <p style="margin:10px 0 0;"><a href="${safeUnsubUrl}" style="color:#4f46e5;text-decoration:underline;">${safeUnsubLabel}</a></p>
</div>`
    : '';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
  </head>
  <body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
    <div style="max-width:640px;margin:0 auto;padding:28px 18px;">
      <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;padding:28px 30px;font-size:15px;line-height:1.65;color:#1e293b;">
        ${bodyHtml}
        ${footer}
      </div>
    </div>
  </body>
</html>`;
}

// Strict header sanitization to prevent CRLF header injection
export function stripHeaderControls(value) {
  return String(value || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim();
}

export function encodeMimeHeader(value) {
  const clean = stripHeaderControls(value);
  if (!clean) return '';
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function encodeQuotedPrintableUtf8(str) {
  // Base64 CTE is cleaner & universally accepted by Gmail API without line-length issues
  return Buffer.from(String(str || ''), 'utf8')
    .toString('base64')
    .replace(/.{1,76}/g, '$&\r\n')
    .trim();
}

export function buildMimeMessage({
  fromName,
  fromEmail,
  toEmail,
  subject,
  html,
  text,
  messageId,
  unsubscribeUrl,
}) {
  const safeFromEmail = stripHeaderControls(fromEmail);
  const safeToEmail = stripHeaderControls(toEmail);
  const safeFromName = stripHeaderControls(fromName);
  const fromHeader = safeFromName
    ? `${encodeMimeHeader(safeFromName).replace(/["\\]/g, '')} <${safeFromEmail}>`
    : safeFromEmail;

  const boundary = `sendcraft_${crypto.randomBytes(12).toString('hex')}`;
  const cleanMessageId = messageId || `<${crypto.randomUUID()}@sendcraft.local>`;
  const plainText = text || htmlToPlainText(html);

  const headers = [
    `From: ${fromHeader}`,
    `To: ${safeToEmail}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    `Message-ID: ${stripHeaderControls(cleanMessageId)}`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
  ];

  if (unsubscribeUrl) {
    const safeUrl = stripHeaderControls(unsubscribeUrl);
    headers.push(`List-Unsubscribe: <${safeUrl}>`);
    headers.push(`List-Unsubscribe-Post: List-Unsubscribe=One-Click`);
  }

  headers.push(`Content-Type: multipart/alternative; boundary="${boundary}"`);

  const parts = [
    `--${boundary}`,
    `Content-Type: text/plain; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    encodeQuotedPrintableUtf8(plainText),
    ``,
    `--${boundary}`,
    `Content-Type: text/html; charset="UTF-8"`,
    `Content-Transfer-Encoding: base64`,
    ``,
    encodeQuotedPrintableUtf8(html),
    ``,
    `--${boundary}--`,
  ];

  const rawMessage = `${headers.join('\r\n')}\r\n\r\n${parts.join('\r\n')}`;
  return {
    messageId: cleanMessageId,
    raw: Buffer.from(rawMessage, 'utf8').toString('base64url'),
  };
}

// Protects against CSV formula injection when opened in Excel/Sheets
export function escapeCsvCell(value) {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers, rows) {
  const headerLine = headers.map(escapeCsvCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','));
  return [headerLine, ...dataLines].join('\r\n');
}
