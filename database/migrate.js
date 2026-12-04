'use strict';
/**
 * Runner migrasi bergaya Laravel.
 *
 * Setiap migrasi adalah modul JS di `database/migrations/` dengan nama
 * bertimestamp `YYYY_MM_DD_HHMMSS_nama.js` yang mengekspor:
 *   up(conn)    -> wajib, menerapkan perubahan
 *   down(conn)  -> opsional, membatalkan perubahan
 *
 * `conn` menyediakan: `isPg`, `query(sql, params)`, `exec(sql)`.
 *
 * Perintah:
 *   node database/migrate.js                 -> jalankan migrasi yang belum ada
 *   node database/migrate.js --fresh         -> hapus semua tabel lalu migrasi ulang (dev/test)
 *   node database/migrate.js --status        -> daftar migrasi & statusnya
 *   node database/migrate.js --rollback      -> batalkan batch terakhir
 *   node database/migrate.js --rollback=2    -> batalkan 2 batch terakhir
 *   node database/migrate.js --seed          -> migrasi lalu jalankan seeder
 */
const fs = require('fs');
const path = require('path');
const config = require('../src/config');
const { splitSql, translateParams } = require('./migrations/helpers');

const isPg = config.db.client === 'pgsql';
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

/**
 * Nama migrasi versi lama (file .sql + migrasi JS `integration_profiles_v1`).
 * Saat runner baru menemukan catatan lama, nama barunya dicatat sebagai sudah
 * dijalankan agar DDL yang tidak idempotent (CREATE TABLE) tidak diulang.
 */
const LEGACY_NAMES = {
  '001_core_schema.sql': '2026_01_01_000001_create_core_schema',
  '002_sessions.sql': '2026_01_01_000002_create_sessions',
  '003_simple_roles.sql': '2026_01_01_000003_simplify_roles',
  '004_manager_it_role.sql': '2026_01_01_000004_add_manager_it_role',
  '005_single_documentation.sql': '2026_01_01_000005_single_documentation',
  '006_ssd_presence.sql': '2026_01_01_000006_add_ssd_presence',
  '007_remove_agent.sql': '2026_01_01_000007_remove_agent_feature',
  '008_company_name.sql': '2026_01_01_000008_add_company_name_setting',
  '009_backup_permission.sql': '2026_01_01_000009_add_backup_permission',
  '010_data_settings.sql': '2026_01_01_000010_add_data_settings_permission',
  '011_spare_parts.sql': '2026_01_01_000011_create_spare_parts',
  integration_profiles_v1: '2026_01_01_000012_integration_profiles',
};

function log(silent) { return (...a) => { if (!silent) console.log(...a); }; }

async function connectDb() {
  if (isPg) {
    const { Client } = require('pg');
    const client = new Client({
      host: config.db.host, port: config.db.port, user: config.db.user,
      password: config.db.password, database: config.db.database,
    });
    await client.connect();
    return {
      isPg: true,
      // Placeholder `?` diterjemahkan ke `$n`, sama seperti lapisan aplikasi.
      query: (sql, params = []) => {
        const t = translateParams(sql, params);
        return client.query(t.sql, t.params).then((r) => r.rows);
      },
      exec: async (sql) => { for (const st of splitSql(sql)) await client.query(st); },
      end: () => client.end(),
    };
  }
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection({
    host: config.db.host, port: config.db.port, user: config.db.user,
    password: config.db.password, database: config.db.database, charset: 'utf8mb4',
    multipleStatements: false,
  });
  return {
    isPg: false,
    query: (sql, params = []) => conn.query(sql, params).then((r) => r[0]),
    exec: async (sql) => { for (const st of splitSql(sql)) await conn.query(st); },
    end: () => conn.end(),
  };
}

/** Daftar file migrasi, terurut berdasarkan nama (timestamp). */
function migrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR)
    // Hanya berkas bergaya `YYYY_MM_DD_HHMMSS_nama.js`; helpers.js dsb. diabaikan.
    .filter((f) => /^\d{4}_\d{2}_\d{2}_\d{6}_.+\.js$/.test(f))
    .sort()
    .map((f) => ({ name: f.replace(/\.js$/, ''), file: path.join(MIGRATIONS_DIR, f) }));
}

async function ensureTable(conn) {
  if (isPg) {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      batch INTEGER NOT NULL DEFAULT 1,
      executed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
    await conn.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS batch INTEGER NOT NULL DEFAULT 1');
    return;
  }
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(190) PRIMARY KEY,
    batch INT NOT NULL DEFAULT 1,
    executed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  const cols = await conn.query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name='schema_migrations' AND column_name='batch'"
  );
  if (!cols.length) await conn.query('ALTER TABLE schema_migrations ADD COLUMN batch INT NOT NULL DEFAULT 1');
}

/** Catat migrasi lama dengan nama baru, lalu buang catatan lama. */
async function importLegacy(conn) {
  const rows = await conn.query('SELECT name FROM schema_migrations');
  const names = new Set(rows.map((r) => r.name));
  const legacy = Object.keys(LEGACY_NAMES).filter((n) => names.has(n));
  if (!legacy.length) return [];
  const migrated = [];
  for (const oldName of legacy) {
    const newName = LEGACY_NAMES[oldName];
    if (names.has(newName)) continue;
    await conn.query(
      isPg ? 'INSERT INTO schema_migrations (name, batch) VALUES ($1, 0) ON CONFLICT DO NOTHING'
        : 'INSERT IGNORE INTO schema_migrations (name, batch) VALUES (?, 0)',
      [newName]
    );
    migrated.push(`${oldName} -> ${newName}`);
  }
  const placeholders = legacy.map((_, i) => (isPg ? `$${i + 1}` : '?')).join(',');
  await conn.query(`DELETE FROM schema_migrations WHERE name IN (${placeholders})`, legacy);
  return migrated;
}

async function dropAllTables(conn, log) {
  if (isPg) {
    const tables = await conn.query("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' AND tablename NOT LIKE 'pg_%'");
    for (const { t } of tables) await conn.query(`DROP TABLE IF EXISTS "${t}" CASCADE`);
    try { await conn.query('DROP FUNCTION IF EXISTS touch_updated_at() CASCADE'); } catch (_) { /* abaikan */ }
    log(`Semua tabel (${tables.length}) dihapus.`);
    return;
  }
  const tables = await conn.query('SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()');
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const { t } of tables) await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  }
  log(`Semua tabel (${tables.length}) dihapus.`);
}

async function applied(conn) {
  const rows = await conn.query('SELECT name, batch, executed_at FROM schema_migrations');
  const map = new Map();
  for (const r of rows) {
    // Catatan nama lama dianggap sudah menjalankan migrasi dengan nama baru.
    const name = LEGACY_NAMES[r.name] || r.name;
    map.set(name, { ...r, name, legacy: Boolean(LEGACY_NAMES[r.name]) });
  }
  return map;
}

async function nextBatch(conn) {
  const rows = await conn.query('SELECT COALESCE(MAX(batch), 0) AS b FROM schema_migrations');
  return Number((rows[0] || {}).b || 0) + 1;
}

/** Jalankan satu migrasi di dalam transaksi (DDL MySQL tidak transaksional, PostgreSQL ya). */
async function runMigration(conn, entry, direction) {
  const mod = require(entry.file);
  const fn = mod[direction];
  if (typeof fn !== 'function') {
    if (direction === 'down') return { skipped: true };
    throw new Error(`Migrasi ${entry.name} tidak memiliki fungsi up().`);
  }
  await conn.query(isPg ? 'BEGIN' : 'SELECT 1');
  try {
    await fn(conn);
    if (isPg) await conn.query('COMMIT');
  } catch (err) {
    if (isPg) { try { await conn.query('ROLLBACK'); } catch (_) { /* abaikan */ } }
    err.message = `${entry.name}: ${err.message}`;
    throw err;
  }
  return { skipped: false };
}

async function migrate({ fresh = false, silent = false } = {}) {
  const out = log(silent);
  out(`Dialek database: ${isPg ? 'PostgreSQL' : 'MySQL/MariaDB'}`);
  const conn = await connectDb();
  try {
    if (fresh) {
      if (config.isProd && !process.env.ALLOW_FRESH) throw new Error('--fresh ditolak di produksi (set ALLOW_FRESH=1 bila benar-benar yakin).');
      await dropAllTables(conn, out);
    }
    await ensureTable(conn);
    const imported = await importLegacy(conn);
    if (imported.length) out(`Catatan migrasi versi lama dipetakan: ${imported.length}.`);

    const done = await applied(conn);
    const files = migrationFiles();
    const pending = files.filter((f) => !done.has(f.name));
    if (!pending.length) {
      out('Database sudah mutakhir.');
      return { ran: 0, batch: null, pending: 0 };
    }
    const batch = await nextBatch(conn);
    out(`Batch ${batch}: ${pending.length} migrasi.`);
    let ran = 0;
    for (const entry of pending) {
      const t0 = Date.now();
      await runMigration(conn, entry, 'up');
      await conn.query(isPg ? 'INSERT INTO schema_migrations (name, batch) VALUES ($1, $2)' : 'INSERT INTO schema_migrations (name, batch) VALUES (?, ?)', [entry.name, batch]);
      out(`→ ${entry.name} (${Date.now() - t0} ms)`);
      ran++;
    }
    out(`Migrasi selesai: ${ran} file dijalankan (batch ${batch}).`);
    return { ran, batch, pending: pending.length };
  } finally {
    await conn.end();
  }
}

/** Batalkan `steps` batch terakhir (default 1). */
async function rollback({ steps = 1, silent = false } = {}) {
  const out = log(silent);
  const conn = await connectDb();
  try {
    await ensureTable(conn);
    const rows = await conn.query('SELECT name, batch FROM schema_migrations ORDER BY batch DESC, name DESC');
    if (!rows.length) { out('Tidak ada migrasi untuk dibatalkan.'); return { rolled: 0 }; }
    const batches = [...new Set(rows.map((r) => Number(r.batch)).filter((b) => b > 0))].sort((a, b) => b - a);
    const targets = new Set(batches.slice(0, Math.max(1, steps)));
    const files = new Map(migrationFiles().map((f) => [f.name, f]));
    const list = rows.filter((r) => targets.has(Number(r.batch)));
    let rolled = 0;
    for (const row of list) {
      const entry = files.get(row.name);
      if (!entry) {
        out(`? ${row.name} (file migrasi tidak ditemukan, catatan dihapus)`);
      } else {
        const res = await runMigration(conn, entry, 'down');
        out(`${res.skipped ? '·' : '←'} ${row.name}${res.skipped ? ' (tanpa down(), hanya catatan dihapus)' : ''}`);
      }
      await conn.query(isPg ? 'DELETE FROM schema_migrations WHERE name = $1' : 'DELETE FROM schema_migrations WHERE name = ?', [row.name]);
      rolled++;
    }
    out(`Rollback selesai: ${rolled} migrasi dibatalkan.`);
    return { rolled };
  } finally {
    await conn.end();
  }
}

/** Ringkasan status migrasi. */
async function status({ silent = false } = {}) {
  const conn = await connectDb();
  try {
    await ensureTable(conn);
    const done = await applied(conn);
    const rows = migrationFiles().map((f) => {
      const r = done.get(f.name);
      return { name: f.name, batch: r ? Number(r.batch) : null, executed_at: r ? r.executed_at : null, pending: !r };
    });
    if (!silent) {
      const pad = Math.max(...rows.map((r) => r.name.length), 20);
      console.log('Status   Batch  Migrasi');
      for (const r of rows) {
        console.log(`${r.pending ? 'Pending ' : 'Ran    '} ${String(r.batch === null ? '-' : r.batch).padEnd(6)} ${r.name.padEnd(pad)}`);
      }
      const unknown = [...done.keys()].filter((n) => !rows.some((r) => r.name === n));
      if (unknown.length) console.log(`\nCatatan tanpa file migrasi: ${unknown.join(', ')}`);
      console.log(`\n${rows.filter((r) => r.pending).length} pending, ${rows.filter((r) => !r.pending).length} sudah dijalankan.`);
    }
    return rows;
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const rb = args.find((a) => a.startsWith('--rollback'));
  const steps = rb && rb.includes('=') ? Number(rb.split('=')[1]) || 1 : 1;
  const task = args.includes('--status') ? status({})
    : rb ? rollback({ steps })
      : migrate({ fresh: args.includes('--fresh') })
        .then(async (r) => {
          if (args.includes('--seed')) {
            const { runSeeders } = require('./seeders');
            await runSeeders({});
          }
          return r;
        });
  task.then(() => process.exit(0)).catch((e) => { console.error('Migrasi gagal:', e.message); process.exit(1); });
}

module.exports = { migrate, rollback, status, migrationFiles, LEGACY_NAMES };
