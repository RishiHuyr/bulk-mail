import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import { db } from '../db/index.js';
import { analyzeCsvRecords, parseCsvBuffer } from '../utils/csv.js';
import { buildCsv, isValidEmail, normalizeEmail } from '../utils/email.js';
import { emitUserEvent } from '../services/events.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const importSchema = z.object({
  batchName: z.string().trim().min(1).max(120).default('CSV Import'),
  filename: z.string().trim().max(200).optional(),
  contacts: z
    .array(
      z.object({
        email: z.string().trim().min(1).max(254),
        name: z.string().trim().max(200).optional().default(''),
        company: z.string().trim().max(200).optional().default(''),
        customFields: z.record(z.string(), z.any()).optional().default({}),
      }),
    )
    .min(1)
    .max(50000),
  stats: z
    .object({
      total: z.number().int().nonnegative().optional(),
      valid: z.number().int().nonnegative().optional(),
      invalid: z.number().int().nonnegative().optional(),
      duplicate: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

const singleContactSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().max(200).optional().default(''),
  company: z.string().trim().max(200).optional().default(''),
});

const suppressionSchema = z.object({
  email: z.string().trim().email().max(254),
  reason: z.enum(['unsubscribed', 'bounced', 'complaint', 'manual']).default('manual'),
  notes: z.string().trim().max(300).optional().default(''),
});

// Direct multipart CSV upload preview (optional backend parsing endpoint)
router.post('/upload/preview', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please attach a CSV file.' });
    }
    const { headers, rows, detected } = parseCsvBuffer(req.file.buffer);
    if (!headers.length) {
      return res.status(400).json({ error: 'CSV file is empty or missing headers.' });
    }
    const mapping = {
      emailCol: req.body.emailCol || detected.emailCol,
      nameCol: req.body.nameCol ?? detected.nameCol,
      firstNameCol: detected.firstNameCol,
      lastNameCol: detected.lastNameCol,
      companyCol: req.body.companyCol ?? detected.companyCol,
    };
    const analyzed = mapping.emailCol ? analyzeCsvRecords(rows, mapping) : null;
    return res.json({
      filename: req.file.originalname,
      headers,
      detected: mapping,
      summary: analyzed?.summary || { total: rows.length, valid: 0, invalid: 0, duplicate: 0 },
      preview: analyzed ? analyzed.valid.slice(0, 100) : [],
      invalidSample: analyzed ? analyzed.invalid.slice(0, 50) : [],
      duplicateSample: analyzed ? analyzed.duplicates.slice(0, 50) : [],
    });
  } catch (err) {
    return next(err);
  }
});

// List uploaded batches with counts
router.get('/batches', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const batches = await db.all(
      `SELECT
         b.*,
         COUNT(c.id) AS contact_count,
         COUNT(CASE WHEN s.id IS NULL AND c.id IS NOT NULL THEN 1 END) AS active_count
       FROM contact_batches b
       LEFT JOIN contacts c ON c.batch_id = b.id AND c.user_id = $1
       LEFT JOIN suppression_list s ON s.user_id = $1 AND s.email = c.email
       WHERE b.user_id = $1
       GROUP BY b.id
       ORDER BY b.created_at DESC`,
      [userId],
    );
    return res.json({
      batches: batches.map((b) => ({
        ...b,
        contact_count: Number(b.contact_count || 0),
        active_count: Number(b.active_count || 0),
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/batches/:id', async (req, res, next) => {
  try {
    const batchId = Number(req.params.id);
    await db.run('DELETE FROM contact_batches WHERE id = $1 AND user_id = $2', [
      batchId,
      req.user.id,
    ]);
    emitUserEvent(req.user.id, 'contacts:updated', {});
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Suppression list CRUD (must be registered before /:id patterns)
router.get('/suppression', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const search = String(req.query.search || '').trim().toLowerCase();
    const params = [userId];
    let where = 'WHERE user_id = $1';
    if (search) {
      params.push(`%${search}%`);
      where += ` AND LOWER(email) LIKE $2`;
    }
    const items = await db.all(
      `SELECT * FROM suppression_list ${where} ORDER BY created_at DESC LIMIT 500`,
      params,
    );
    const totalRow = await db.get(
      `SELECT COUNT(*) AS count FROM suppression_list ${where}`,
      params,
    );
    return res.json({ items, total: Number(totalRow?.count || 0) });
  } catch (err) {
    return next(err);
  }
});

router.post('/suppression', async (req, res, next) => {
  try {
    const parsed = suppressionSchema.parse(req.body);
    const email = normalizeEmail(parsed.email);
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO suppression_list (user_id, email, reason, notes, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, email) DO UPDATE SET reason = EXCLUDED.reason, notes = EXCLUDED.notes`,
      [req.user.id, email, parsed.reason, parsed.notes, now],
    );

    emitUserEvent(req.user.id, 'contacts:updated', {});
    emitUserEvent(req.user.id, 'dashboard:updated', {});
    return res.status(201).json({ ok: true, email });
  } catch (err) {
    return next(err);
  }
});

router.delete('/suppression/:id', async (req, res, next) => {
  try {
    await db.run('DELETE FROM suppression_list WHERE id = $1 AND user_id = $2', [
      Number(req.params.id),
      req.user.id,
    ]);
    emitUserEvent(req.user.id, 'contacts:updated', {});
    emitUserEvent(req.user.id, 'dashboard:updated', {});
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

// Return IDs matching current filter (for "Select all valid" across pages)
router.get('/ids', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const search = String(req.query.search || '').trim().toLowerCase();
    const batchId = req.query.batchId ? Number(req.query.batchId) : null;
    const excludeSuppressed = String(req.query.excludeSuppressed || '') === 'true';

    const params = [userId];
    let idx = 2;
    let where = 'WHERE c.user_id = $1';
    if (batchId) {
      where += ` AND c.batch_id = $${idx++}`;
      params.push(batchId);
    }
    if (search) {
      where += ` AND (LOWER(c.email) LIKE $${idx} OR LOWER(c.name) LIKE $${idx} OR LOWER(c.company) LIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }
    if (excludeSuppressed) {
      where += ' AND s.id IS NULL';
    }

    const rows = await db.all(
      `SELECT c.id FROM contacts c
       LEFT JOIN suppression_list s ON s.user_id = c.user_id AND s.email = c.email
       ${where}`,
      params,
    );
    return res.json({ ids: rows.map((r) => Number(r.id)) });
  } catch (err) {
    return next(err);
  }
});

// Export contacts as CSV
router.get('/export', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const search = String(req.query.search || '').trim().toLowerCase();
    const batchId = req.query.batchId ? Number(req.query.batchId) : null;

    const params = [userId];
    let idx = 2;
    let where = 'WHERE c.user_id = $1';
    if (batchId) {
      where += ` AND c.batch_id = $${idx++}`;
      params.push(batchId);
    }
    if (search) {
      where += ` AND (LOWER(c.email) LIKE $${idx} OR LOWER(c.name) LIKE $${idx} OR LOWER(c.company) LIKE $${idx})`;
      params.push(`%${search}%`);
    }

    const rows = await db.all(
      `SELECT c.email, c.name, c.company, b.name AS batch_name,
              CASE WHEN s.id IS NOT NULL THEN 'suppressed' ELSE c.status END AS status,
              c.created_at
       FROM contacts c
       LEFT JOIN contact_batches b ON b.id = c.batch_id
       LEFT JOIN suppression_list s ON s.user_id = c.user_id AND s.email = c.email
       ${where}
       ORDER BY c.created_at DESC`,
      params,
    );

    const csv = buildCsv(
      ['Email', 'Name', 'Company', 'List', 'Status', 'Created At'],
      rows.map((r) => [r.email, r.name, r.company, r.batch_name || '', r.status, r.created_at]),
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="contacts-export.csv"');
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

// Paginated contacts list
router.get('/', async (req, res, next) => {
  try {
    const userId = req.user.id;
    const search = String(req.query.search || '').trim().toLowerCase();
    const batchId = req.query.batchId ? Number(req.query.batchId) : null;
    const excludeSuppressed = String(req.query.excludeSuppressed || '') === 'true';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)));
    const offset = (page - 1) * limit;

    const params = [userId];
    let idx = 2;
    let where = 'WHERE c.user_id = $1';
    if (batchId) {
      where += ` AND c.batch_id = $${idx++}`;
      params.push(batchId);
    }
    if (search) {
      where += ` AND (LOWER(c.email) LIKE $${idx} OR LOWER(c.name) LIKE $${idx} OR LOWER(c.company) LIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }
    if (excludeSuppressed) {
      where += ' AND s.id IS NULL';
    }

    const countRow = await db.get(
      `SELECT COUNT(*) AS count
       FROM contacts c
       LEFT JOIN suppression_list s ON s.user_id = c.user_id AND s.email = c.email
       ${where}`,
      params,
    );

    const rows = await db.all(
      `SELECT c.*, b.name AS batch_name,
              CASE WHEN s.id IS NOT NULL THEN 1 ELSE 0 END AS is_suppressed,
              s.reason AS suppression_reason
       FROM contacts c
       LEFT JOIN contact_batches b ON b.id = c.batch_id
       LEFT JOIN suppression_list s ON s.user_id = c.user_id AND s.email = c.email
       ${where}
       ORDER BY c.created_at DESC, c.id DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset],
    );

    return res.json({
      contacts: rows,
      total: Number(countRow?.count || 0),
      page,
      limit,
    });
  } catch (err) {
    return next(err);
  }
});

// Import validated CSV batch
router.post('/import', async (req, res, next) => {
  try {
    const parsed = importSchema.parse(req.body);
    const userId = req.user.id;
    const now = new Date().toISOString();

    const result = await db.transaction(async (tx) => {
      const batchRes = await tx.run(
        `INSERT INTO contact_batches (user_id, name, filename, total_rows, valid_rows, invalid_rows, duplicate_rows, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          userId,
          parsed.batchName,
          parsed.filename || '',
          parsed.stats?.total ?? parsed.contacts.length,
          parsed.stats?.valid ?? parsed.contacts.length,
          parsed.stats?.invalid ?? 0,
          parsed.stats?.duplicate ?? 0,
          now,
        ],
      );
      const batchId = Number(batchRes.rows[0].id);

      const suppressedRows = await tx.all(
        'SELECT email FROM suppression_list WHERE user_id = $1',
        [userId],
      );
      const suppressedSet = new Set(suppressedRows.map((r) => r.email));

      const seen = new Set();
      let inserted = 0;
      let duplicatesSkipped = 0;
      let invalidSkipped = 0;
      let suppressedCount = 0;

      for (const item of parsed.contacts) {
        const email = normalizeEmail(item.email);
        if (!isValidEmail(email)) {
          invalidSkipped += 1;
          continue;
        }
        if (seen.has(email)) {
          duplicatesSkipped += 1;
          continue;
        }
        seen.add(email);
        if (suppressedSet.has(email)) suppressedCount += 1;

        const insertRes = await tx.run(
          `INSERT INTO contacts (user_id, batch_id, email, name, company, custom_fields, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'valid', $7, $7)
           ON CONFLICT (user_id, email) DO NOTHING`,
          [userId, batchId, email, item.name || '', item.company || '', item.customFields || {}, now],
        );
        if (insertRes.changes > 0) inserted += 1;
        else duplicatesSkipped += 1;
      }

      return { batchId, inserted, duplicatesSkipped, invalidSkipped, suppressedCount };
    });

    emitUserEvent(userId, 'contacts:updated', {});
    emitUserEvent(userId, 'dashboard:updated', {});
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

// Add single contact manually
router.post('/', async (req, res, next) => {
  try {
    const parsed = singleContactSchema.parse(req.body);
    const email = normalizeEmail(parsed.email);
    const now = new Date().toISOString();

    const existing = await db.get(
      'SELECT id FROM contacts WHERE user_id = $1 AND email = $2',
      [req.user.id, email],
    );
    if (existing) {
      return res.status(409).json({ error: 'This email address is already in your contacts.' });
    }

    const resRow = await db.run(
      `INSERT INTO contacts (user_id, email, name, company, custom_fields, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'valid', $6, $6)
       RETURNING *`,
      [req.user.id, email, parsed.name, parsed.company, {}, now],
    );
    emitUserEvent(req.user.id, 'contacts:updated', {});
    emitUserEvent(req.user.id, 'dashboard:updated', {});
    return res.status(201).json({ contact: resRow.rows[0] });
  } catch (err) {
    return next(err);
  }
});

router.post('/bulk-delete', async (req, res, next) => {
  try {
    const ids = Array.isArray(req.body?.ids)
      ? req.body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    if (ids.length === 0) return res.json({ deleted: 0 });

    const placeholders = ids.map((_, i) => `$${i + 2}`).join(',');
    const resDel = await db.run(
      `DELETE FROM contacts WHERE user_id = $1 AND id IN (${placeholders})`,
      [req.user.id, ...ids],
    );
    emitUserEvent(req.user.id, 'contacts:updated', {});
    emitUserEvent(req.user.id, 'dashboard:updated', {});
    return res.json({ deleted: resDel.changes });
  } catch (err) {
    return next(err);
  }
});

export default router;
