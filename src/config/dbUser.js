'use strict';
/**
 * Koneksi ke database sumber user & unit (`db_user`, aplikasi sistem-user).
 *
 * Sengaja dipisah dari `config/db.js` karena database ini selalu PostgreSQL
 * dan hanya dipakai untuk modul integrasi user. Semua query memakai placeholder
 * `?` yang diterjemahkan ke `$1, $2, ...`.
 */
const config = require('./index');

let pool = null;
let typesConfigured = false;

function ensurePool() {
  if (pool) return pool;
  if (!config.dbUser.enabled) {
    throw Object.assign(new Error('Integrasi db_user dinonaktifkan (DB_USER_ENABLED=0).'), { status: 503 });
  }

  const { Pool, types } = require('pg');
  if (!typesConfigured) {
    types.setTypeParser(20, (v) => (v === null ? null : parseInt(v, 10)));
    types.setTypeParser(21, (v) => (v === null ? null : parseInt(v, 10)));
    types.setTypeParser(23, (v) => (v === null ? null : parseInt(v, 10)));
    types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));
    const asDate = (v) => (v === null ? null : String(v).slice(0, 10));
    const asStamp = (v) => {
      if (v === null) return null;
      const m = String(v).match(/(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/);
      return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6]}` : String(v);
    };
    types.setTypeParser(1082, asDate);
    types.setTypeParser(1114, asStamp);
    types.setTypeParser(1184, asStamp);
    typesConfigured = true;
  }

  pool = new Pool({
    host: config.dbUser.host,
    port: config.dbUser.port,
    user: config.dbUser.user,
    password: config.dbUser.password,
    database: config.dbUser.database,
    max: config.dbUser.connectionLimit,
  });
  return pool;
}

function translate(sql, params) {
  let out = '';
  let idx = 0;
  let p = 0;
  let inStr = false;
  const expanded = [];
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inStr) {
      out += ch;
      if (ch === "'") {
        if (sql[i + 1] === "'") { out += sql[i + 1]; i++; } else inStr = false;
      }
      continue;
    }
    if (ch === "'") { inStr = true; out += ch; continue; }
    if (ch === '?') {
      const val = params[p++];
      if (Array.isArray(val)) {
        if (!val.length) out += 'NULL';
        else out += val.map((v) => { idx++; expanded.push(v); return `$${idx}`; }).join(',');
      } else {
        idx++;
        expanded.push(val);
        out += `$${idx}`;
      }
      continue;
    }
    out += ch;
  }
  out = out.replace(/\bLIKE\b/g, 'ILIKE');
  return { sql: out, params: expanded };
}

async function query(sql, params = []) {
  const t = translate(sql, params);
  const res = await ensurePool().query(t.sql, t.params);
  return res.rows;
}

async function one(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

async function transaction(fn) {
  const client = await ensurePool().connect();
  try {
    await client.query('BEGIN');
    const run = async (sql, params = []) => {
      const t = translate(sql, params);
      const res = await client.query(t.sql, t.params);
      return res.rows;
    };
    const helpers = {
      conn: client,
      query: run,
      one: async (sql, params = []) => (await run(sql, params))[0] || null,
    };
    const result = await fn(helpers);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* abaikan */ }
    throw err;
  } finally {
    client.release();
  }
}

async function close() {
  if (pool) { const p = pool; pool = null; await p.end(); }
}

module.exports = { pool: () => ensurePool(), query, one, transaction, close, isEnabled: () => config.dbUser.enabled };
