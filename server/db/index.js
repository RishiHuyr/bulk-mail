import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

let pool = null;
let sqliteDb = null;
let initialized = false;

export const dbClient = config.db.client;
export const isPostgres = dbClient === 'postgres';

// Converts $1, $2 positional placeholders (supporting reuse) to SQLite '?'
function convertParamsForSqlite(sql, params = []) {
  const mappedParams = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_, idxStr) => {
    const idx = Number(idxStr) - 1;
    const raw = params[idx];
    if (raw === undefined) mappedParams.push(null);
    else if (typeof raw === 'boolean') mappedParams.push(raw ? 1 : 0);
    else if (raw instanceof Date) mappedParams.push(raw.toISOString());
    else if (raw !== null && typeof raw === 'object') mappedParams.push(JSON.stringify(raw));
    else mappedParams.push(raw);
    return '?';
  });
  return { sql: convertedSql, params: mappedParams };
}

function normalizeRow(row) {
  if (!row) return null;
  const out = { ...row };
  if (typeof out.custom_fields === 'string') {
    try {
      out.custom_fields = JSON.parse(out.custom_fields);
    } catch {
      out.custom_fields = {};
    }
  }
  if (typeof out.meta === 'string') {
    try {
      out.meta = JSON.parse(out.meta);
    } catch {
      out.meta = {};
    }
  }
  if (out.needs_reconnect !== undefined) out.needs_reconnect = Boolean(out.needs_reconnect);
  if (out.opt_in_confirmed !== undefined) out.opt_in_confirmed = Boolean(out.opt_in_confirmed);
  if (out.is_suppressed !== undefined) out.is_suppressed = Boolean(out.is_suppressed);
  return out;
}

export async function initDb() {
  if (initialized) return;

  if (isPostgres) {
    pool = new pg.Pool({
      connectionString: config.db.url,
      ssl: config.db.ssl ? { rejectUnauthorized: false } : undefined,
      max: 20,
    });
    const schema = fs.readFileSync(path.join(__dirname, 'schema.postgres.sql'), 'utf8');
    await pool.query(schema);
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    if (config.db.sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(config.db.sqlitePath), { recursive: true });
    }
    sqliteDb = new DatabaseSync(config.db.sqlitePath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    sqliteDb.exec('PRAGMA busy_timeout = 5000;');
    const schema = fs.readFileSync(path.join(__dirname, 'schema.sqlite.sql'), 'utf8');
    sqliteDb.exec(schema);
  }

  initialized = true;
}

export async function closeDb() {
  if (pool) {
    await pool.end();
    pool = null;
  }
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
  initialized = false;
}

export async function all(sql, params = []) {
  await initDb();
  if (isPostgres) {
    const res = await pool.query(sql, params);
    return res.rows.map(normalizeRow);
  }
  const q = convertParamsForSqlite(sql, params);
  return sqliteDb.prepare(q.sql).all(...q.params).map(normalizeRow);
}

export async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0] || null;
}

export async function run(sql, params = []) {
  await initDb();
  if (isPostgres) {
    const res = await pool.query(sql, params);
    return { changes: res.rowCount || 0, rows: res.rows.map(normalizeRow) };
  }
  const q = convertParamsForSqlite(sql, params);
  const stmt = sqliteDb.prepare(q.sql);
  if (/\bRETURNING\b/i.test(q.sql)) {
    const rows = stmt.all(...q.params).map(normalizeRow);
    return { changes: rows.length, rows, lastInsertRowid: rows[0]?.id };
  }
  const info = stmt.run(...q.params);
  return {
    changes: Number(info.changes || 0),
    lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : undefined,
    rows: [],
  };
}

export async function transaction(fn) {
  await initDb();
  if (isPostgres) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const tx = {
        all: async (sql, params = []) => (await client.query(sql, params)).rows.map(normalizeRow),
        get: async (sql, params = []) =>
          (await client.query(sql, params)).rows.map(normalizeRow)[0] || null,
        run: async (sql, params = []) => {
          const res = await client.query(sql, params);
          return { changes: res.rowCount || 0, rows: res.rows.map(normalizeRow) };
        },
      };
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  sqliteDb.exec('BEGIN IMMEDIATE;');
  try {
    const tx = {
      all: async (sql, params = []) => {
        const q = convertParamsForSqlite(sql, params);
        return sqliteDb.prepare(q.sql).all(...q.params).map(normalizeRow);
      },
      get: async (sql, params = []) => {
        const q = convertParamsForSqlite(sql, params);
        const rows = sqliteDb.prepare(q.sql).all(...q.params).map(normalizeRow);
        return rows[0] || null;
      },
      run: async (sql, params = []) => {
        const q = convertParamsForSqlite(sql, params);
        const stmt = sqliteDb.prepare(q.sql);
        if (/\bRETURNING\b/i.test(q.sql)) {
          const rows = stmt.all(...q.params).map(normalizeRow);
          return { changes: rows.length, rows, lastInsertRowid: rows[0]?.id };
        }
        const info = stmt.run(...q.params);
        return {
          changes: Number(info.changes || 0),
          lastInsertRowid: info.lastInsertRowid !== undefined ? Number(info.lastInsertRowid) : undefined,
          rows: [],
        };
      },
    };
    const result = await fn(tx);
    sqliteDb.exec('COMMIT;');
    return result;
  } catch (err) {
    sqliteDb.exec('ROLLBACK;');
    throw err;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export const db = {
  client: dbClient,
  isPostgres,
  init: initDb,
  close: closeDb,
  all,
  get,
  run,
  transaction,
  nowIso,
};
