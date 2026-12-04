'use strict';
/**
 * Skema inti PM-IT: akses & akun, struktur organisasi, aset, maintenance,
 * audit, dan registri data demo.
 *
 * Isi DDL ada di `sql/mysql|pgsql/2026_01_01_000001_create_core_schema.sql`
 * agar perbedaan dialek (tipe kolom, trigger, engine) tetap terbaca jelas.
 */
const { readSql, runSql, dropTableIfExists } = require('./helpers');

// Urutan pembalikan: tabel anak lebih dulu agar FK tidak menghalangi.
const TABLES = [
  'agent_readings', 'agent_tokens',
  'follow_up_actions', 'user_complaints', 'repair_records', 'maintenance_attachments',
  'maintenance_tasks', 'maintenance_battery_readings', 'maintenance_storage_readings',
  'maintenance_records', 'maintenance_schedules',
  'storage_devices', 'asset_movements', 'asset_assignments', 'assets',
  'users', 'employees', 'work_units', 'locations', 'departments',
  'task_definitions', 'app_settings', 'hardware_thresholds', 'maintenance_intervals',
  'number_sequences', 'demo_registry', 'audit_logs',
  'role_permissions', 'permissions', 'roles',
];

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000001_create_core_schema'));
}

async function down(conn) {
  if (conn.isPg) {
    await conn.query(`DROP TABLE IF EXISTS ${TABLES.map((t) => `"${t}"`).join(', ')} CASCADE`);
    await conn.query('DROP FUNCTION IF EXISTS touch_updated_at() CASCADE');
    return;
  }
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const t of TABLES) await dropTableIfExists(conn, t);
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}

module.exports = { up, down };
