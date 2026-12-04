'use strict';
/**
 * Utilitas bersama untuk file migrasi.
 *
 * Setiap migrasi menerima `conn` dari runner dengan antarmuka seragam:
 *   conn.isPg            -> true bila PostgreSQL
 *   conn.query(sql, [p]) -> baris hasil (array) untuk SELECT, objek hasil untuk DML
 *   conn.exec(sql)       -> jalankan SQL yang mungkin berisi banyak statement
 *
 * SQL ditulis apa adanya sesuai dialek (tanpa penerjemahan placeholder), jadi
 * migrasi yang butuh dua dialek memilih berkas SQL sendiri atau bercabang
 * lewat `conn.isPg`.
 *
 * Fungsi di sini membuat migrasi tetap aman dijalankan ulang (idempotent)
 * dan tidak bergantung pada dialek SQL secara langsung.
 */
const fs = require('fs');
const path = require('path');

const SQL_DIR = path.join(__dirname, 'sql');

/** Path berkas SQL untuk dialek aktif (null bila tidak ada). */
function sqlPath(conn, name) {
  const p = path.join(SQL_DIR, conn.isPg ? 'pgsql' : 'mysql', `${name}.sql`);
  return fs.existsSync(p) ? p : null;
}

/** Baca isi berkas SQL migrasi (null bila tidak tersedia untuk dialek ini). */
function readSql(conn, name) {
  const p = sqlPath(conn, name);
  return p ? fs.readFileSync(p, 'utf8') : null;
}

/** Pisahkan SQL menjadi statement; sadar dollar-quoting ($$...$$) PostgreSQL. */
function splitSql(sql) {
  const out = [];
  let cur = '';
  let inDollar = false;
  const lines = String(sql).split('\n');
  for (const raw of lines) {
    const line = raw.replace(/^\s*--.*$/, '');
    cur += line + '\n';
    const dollars = (line.match(/\$\$/g) || []).length;
    if (dollars % 2 === 1) inDollar = !inDollar;
    if (!inDollar && /;\s*$/.test(line)) {
      const stmt = cur.trim();
      if (stmt.replace(/;$/, '').trim()) out.push(stmt);
      cur = '';
    }
  }
  const rest = cur.trim();
  if (rest) out.push(rest);
  return out;
}

/** Jalankan seluruh statement pada teks SQL secara berurutan. */
async function runSql(conn, sql) {
  const statements = splitSql(sql);
  for (const st of statements) await conn.query(st);
  return statements.length;
}

/**
 * Terjemahkan placeholder `?` menjadi `$1, $2, ...` untuk PostgreSQL.
 * Sama seperti lapisan `src/config/db.js`, agar migrasi dapat menulis satu SQL
 * untuk kedua dialek. Literal string dilewati; array dikembangkan untuk IN (?).
 */
function translateParams(sql, params = []) {
  // SQL yang sudah memakai $n (mis. hasil information_schema) dibiarkan apa
  // adanya beserta parameternya.
  if (!sql.includes('?')) return { sql, params };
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
        idx++; expanded.push(val); out += `$${idx}`;
      }
      continue;
    }
    out += ch;
  }
  return { sql: out, params: expanded };
}

async function tableExists(conn, table) {
  if (conn.isPg) {
    const rows = await conn.query(
      "SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=$1",
      [table]
    );
    return rows.length > 0;
  }
  const rows = await conn.query(
    'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
    [table]
  );
  return rows.length > 0;
}

async function columnExists(conn, table, column) {
  if (conn.isPg) {
    const rows = await conn.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2",
      [table, column]
    );
    return rows.length > 0;
  }
  const rows = await conn.query(
    'SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
    [table, column]
  );
  return rows.length > 0;
}

async function indexExists(conn, table, index) {
  if (conn.isPg) {
    const rows = await conn.query('SELECT 1 FROM pg_indexes WHERE schemaname = $1 AND indexname = $2', ['public', index]);
    return rows.length > 0;
  }
  const rows = await conn.query('SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?', [table, index]);
  return rows.length > 0;
}

async function constraintExists(conn, table, constraint) {
  if (conn.isPg) {
    const rows = await conn.query(
      "SELECT 1 FROM information_schema.table_constraints WHERE table_schema='public' AND table_name=$1 AND constraint_name=$2",
      [table, constraint]
    );
    return rows.length > 0;
  }
  const rows = await conn.query(
    'SELECT 1 FROM information_schema.table_constraints WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = ?',
    [table, constraint]
  );
  return rows.length > 0;
}

/** Tambah kolom bila belum ada. */
async function addColumn(conn, table, column, definition) {
  if (await columnExists(conn, table, column)) return false;
  await conn.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

/** Hapus kolom bila ada. */
async function dropColumn(conn, table, column) {
  if (!(await columnExists(conn, table, column))) return false;
  await conn.query(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  return true;
}

/** Hapus constraint/unique index bila ada (nama berbeda antar dialek). */
async function dropConstraintIfExists(conn, table, constraint) {
  if (conn.isPg) {
    await conn.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${constraint}`);
    return;
  }
  if (await indexExists(conn, table, constraint)) await conn.query(`ALTER TABLE ${table} DROP INDEX ${constraint}`);
}

/** Hapus tabel bila ada (urutan pemanggil yang menentukan). */
async function dropTableIfExists(conn, table) {
  if (!(await tableExists(conn, table))) return false;
  await conn.query(`DROP TABLE IF EXISTS ${table}`);
  return true;
}

module.exports = {
  SQL_DIR, sqlPath, readSql, splitSql, runSql, translateParams,
  tableExists, columnExists, indexExists, constraintExists,
  addColumn, dropColumn, dropConstraintIfExists, dropTableIfExists,
};
