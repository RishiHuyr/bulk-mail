import { parse } from 'csv-parse/sync';
import { isValidEmail, normalizeEmail } from './email.js';

const EMAIL_HEADER_REGEX = /^(e[-_.\s]?mail|email[-_.\s]?address|mail|contact[-_.\s]?email|recipient)$/i;
const NAME_HEADER_REGEX = /^(full[-_.\s]?name|name|contact[-_.\s]?name|recipient[-_.\s]?name)$/i;
const FIRST_NAME_REGEX = /^(first[-_.\s]?name|fname|given[-_.\s]?name)$/i;
const LAST_NAME_REGEX = /^(last[-_.\s]?name|lname|surname|family[-_.\s]?name)$/i;
const COMPANY_HEADER_REGEX = /^(company|company[-_.\s]?name|organization|org|business|employer)$/i;

export function detectCsvColumns(headers, rows = []) {
  const clean = headers.map((h) => String(h || '').trim());

  let emailCol = clean.find((h) => EMAIL_HEADER_REGEX.test(h)) || '';
  if (!emailCol) {
    emailCol = clean.find((h) => /email|mail/i.test(h)) || '';
  }
  if (!emailCol && rows.length > 0) {
    let bestScore = 0;
    const sample = rows.slice(0, 50);
    for (const h of clean) {
      const hits = sample.reduce((acc, r) => acc + (isValidEmail(r[h]) ? 1 : 0), 0);
      const ratio = hits / Math.max(sample.length, 1);
      if (ratio >= 0.4 && ratio > bestScore) {
        bestScore = ratio;
        emailCol = h;
      }
    }
  }

  let nameCol = clean.find((h) => NAME_HEADER_REGEX.test(h)) || '';
  const firstNameCol = clean.find((h) => FIRST_NAME_REGEX.test(h)) || '';
  const lastNameCol = clean.find((h) => LAST_NAME_REGEX.test(h)) || '';
  if (!nameCol && !firstNameCol) {
    nameCol = clean.find((h) => /\bname\b/i.test(h) && !/company|org|business/i.test(h)) || '';
  }

  let companyCol = clean.find((h) => COMPANY_HEADER_REGEX.test(h)) || '';
  if (!companyCol) {
    companyCol = clean.find((h) => /company|organization|org|business/i.test(h)) || '';
  }

  return { emailCol, nameCol, firstNameCol, lastNameCol, companyCol };
}

export function parseCsvBuffer(buffer) {
  const content = buffer.toString('utf8').replace(/^\uFEFF/, '');
  const records = parse(content, {
    columns: (header) => header.map((h) => String(h || '').trim()),
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  });

  const headers = records.length > 0 ? Object.keys(records[0]) : [];
  const detected = detectCsvColumns(headers, records);
  return { headers, rows: records, detected };
}

export function analyzeCsvRecords(rows, mapping) {
  const seen = new Set();
  const valid = [];
  const invalid = [];
  const duplicates = [];

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const emailRaw = String(raw[mapping.emailCol] || '').trim();
    const email = normalizeEmail(emailRaw);

    let name = '';
    if (mapping.nameCol) name = String(raw[mapping.nameCol] || '').trim();
    else if (mapping.firstNameCol || mapping.lastNameCol) {
      name = [raw[mapping.firstNameCol], raw[mapping.lastNameCol]]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(' ');
    }
    const company = mapping.companyCol ? String(raw[mapping.companyCol] || '').trim() : '';

    const customFields = {};
    for (const [k, v] of Object.entries(raw)) {
      if (
        k !== mapping.emailCol &&
        k !== mapping.nameCol &&
        k !== mapping.firstNameCol &&
        k !== mapping.lastNameCol &&
        k !== mapping.companyCol
      ) {
        const cleanVal = String(v ?? '').trim();
        if (cleanVal) {
          customFields[k.toLowerCase().replace(/[^a-z0-9_]+/g, '_')] = cleanVal;
        }
      }
    }

    if (!isValidEmail(emailRaw)) {
      invalid.push({ rowNumber: i + 2, email: emailRaw, name, company, reason: 'Invalid email format' });
      continue;
    }
    if (seen.has(email)) {
      duplicates.push({ rowNumber: i + 2, email, name, company, reason: 'Duplicate in CSV' });
      continue;
    }
    seen.add(email);
    valid.push({ email, name, company, customFields });
  }

  return {
    valid,
    invalid,
    duplicates,
    summary: {
      total: rows.length,
      valid: valid.length,
      invalid: invalid.length,
      duplicate: duplicates.length,
    },
  };
}
