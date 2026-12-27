import Papa from 'papaparse';

const EMAIL_HEADER_REGEX = /^(e[-_.\s]?mail|email[-_.\s]?address|mail|contact[-_.\s]?email|recipient)$/i;
const NAME_HEADER_REGEX = /^(full[-_.\s]?name|name|contact[-_.\s]?name|recipient[-_.\s]?name)$/i;
const FIRST_NAME_REGEX = /^(first[-_.\s]?name|fname|given[-_.\s]?name)$/i;
const LAST_NAME_REGEX = /^(last[-_.\s]?name|lname|surname|family[-_.\s]?name)$/i;
const COMPANY_HEADER_REGEX = /^(company|company[-_.\s]?name|organization|org|business|employer)$/i;

const EMAIL_FORMAT_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function isValidEmailFormat(value) {
  const email = String(value || '').trim();
  if (!email || email.length > 254) return false;
  if (email.includes('..') || /\s/.test(email)) return false;
  const [local, domain] = email.split('@');
  if (!local || !domain || local.length > 64) return false;
  if (!EMAIL_FORMAT_REGEX.test(email)) return false;
  const tld = domain.split('.').pop();
  return Boolean(tld && tld.length >= 2 && /^[a-zA-Z]+$/.test(tld));
}

export function detectColumns(headers, sampleRows) {
  const cleanHeaders = headers.map((h) => String(h || '').trim());

  let emailCol = cleanHeaders.find((h) => EMAIL_HEADER_REGEX.test(h)) || '';
  if (!emailCol) {
    // Fuzzy match header containing "email" or "mail"
    emailCol = cleanHeaders.find((h) => /email|mail/i.test(h)) || '';
  }
  if (!emailCol && sampleRows.length > 0) {
    // Sniff column contents
    let bestScore = 0;
    for (const h of cleanHeaders) {
      let validHits = 0;
      const slice = sampleRows.slice(0, 50);
      for (const row of slice) {
        if (isValidEmailFormat(row[h])) validHits += 1;
      }
      const ratio = validHits / Math.max(slice.length, 1);
      if (ratio >= 0.4 && ratio > bestScore) {
        bestScore = ratio;
        emailCol = h;
      }
    }
  }

  let nameCol = cleanHeaders.find((h) => NAME_HEADER_REGEX.test(h)) || '';
  const firstNameCol = cleanHeaders.find((h) => FIRST_NAME_REGEX.test(h)) || '';
  const lastNameCol = cleanHeaders.find((h) => LAST_NAME_REGEX.test(h)) || '';
  if (!nameCol && !firstNameCol) {
    nameCol = cleanHeaders.find((h) => /\bname\b/i.test(h) && !/company|org|business/i.test(h)) || '';
  }

  let companyCol = cleanHeaders.find((h) => COMPANY_HEADER_REGEX.test(h)) || '';
  if (!companyCol) {
    companyCol = cleanHeaders.find((h) => /company|organization|org|business/i.test(h)) || '';
  }

  return { emailCol, nameCol, firstNameCol, lastNameCol, companyCol };
}

export function parseCsvFile(file) {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.replace(/^\uFEFF/, '').trim(),
      complete: (results) => {
        const headers = results.meta.fields || [];
        const rows = results.data || [];
        if (headers.length === 0) {
          reject(new Error('The CSV file appears to be empty or missing a header row.'));
          return;
        }
        const detected = detectColumns(headers, rows);
        resolve({
          headers,
          rows,
          detected,
          errors: results.errors || [],
        });
      },
      error: (err) => reject(err),
    });
  });
}

export function analyzeCsvRows(rows, mapping) {
  const seen = new Set();
  const analyzed = [];
  let validCount = 0;
  let invalidCount = 0;
  let duplicateCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const emailRaw = String(raw[mapping.emailCol] || '').trim();
    const email = emailRaw.toLowerCase();

    let name = '';
    if (mapping.nameCol) {
      name = String(raw[mapping.nameCol] || '').trim();
    } else if (mapping.firstNameCol || mapping.lastNameCol) {
      name = [raw[mapping.firstNameCol], raw[mapping.lastNameCol]]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .join(' ');
    }

    const company = mapping.companyCol ? String(raw[mapping.companyCol] || '').trim() : '';

    // Capture extra columns for personalization variables
    const customFields = {};
    for (const [key, val] of Object.entries(raw)) {
      if (
        key !== mapping.emailCol &&
        key !== mapping.nameCol &&
        key !== mapping.firstNameCol &&
        key !== mapping.lastNameCol &&
        key !== mapping.companyCol
      ) {
        const cleanVal = String(val ?? '').trim();
        if (cleanVal) {
          customFields[key.toLowerCase().replace(/[^a-z0-9_]+/g, '_')] = cleanVal;
        }
      }
    }

    let status = 'valid';
    let reason = '';

    if (!isValidEmailFormat(emailRaw)) {
      status = 'invalid';
      reason = emailRaw ? 'Invalid email format' : 'Missing email address';
      invalidCount += 1;
    } else if (seen.has(email)) {
      status = 'duplicate';
      reason = 'Duplicate in CSV';
      duplicateCount += 1;
    } else {
      seen.add(email);
      validCount += 1;
    }

    analyzed.push({
      rowNumber: i + 2,
      email: email || emailRaw,
      name,
      company,
      customFields,
      status,
      reason,
      selected: status === 'valid',
    });
  }

  return {
    rows: analyzed,
    summary: {
      total: rows.length,
      valid: validCount,
      invalid: invalidCount,
      duplicate: duplicateCount,
    },
  };
}

export function downloadSampleCsv() {
  const sample = [
    'Name,Email,Company,Role,OptedIn',
    'Maya Patel,maya.patel@northstarlabs.example,Northstar Labs,Product Lead,yes',
    'David Kim,david.kim@harborline.example,Harborline Logistics,Operations Manager,yes',
    'Sofia Alvarez,sofia.alvarez@brightleaf.example,Brightleaf Health,Head of Growth,yes',
    "Liam O'Connor,liam.oconnor@cobaltcloud.example,Cobalt Cloud,CTO,yes",
    'Priya Nair,priya.nair@verveanalytics.example,Verve Analytics,Data Director,yes',
    'Hannah Brooks,hannah.brooks@solstice.example,Solstice Design,Founder,yes',
    'Duplicate Entry,MAYA.PATEL@northstarlabs.example,Northstar Labs,Product Lead,yes',
    'Bad Email Row,not-an-email-address,Acme Corp,Analyst,yes',
  ].join('\n');

  const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sample-contacts.csv';
  a.click();
  URL.revokeObjectURL(url);
}
