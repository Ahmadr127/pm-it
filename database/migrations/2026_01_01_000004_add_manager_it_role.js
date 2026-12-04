'use strict';
/**
 * Role Manager IT untuk instalasi yang sudah menjalankan migrasi 003 versi awal
 * (belum ada Manager IT). Pada instalasi baru role dibuat oleh seeder.
 */
const { readSql, runSql, tableExists } = require('./helpers');

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000004_add_manager_it_role'));
}

async function down(conn) {
  if (!(await tableExists(conn, 'roles'))) return;
  await conn.query("UPDATE users SET role_id = (SELECT id FROM roles WHERE code='ADMIN') WHERE role_id IN (SELECT id FROM roles WHERE code='MANAGER_IT')");
  if (await tableExists(conn, 'role_permissions')) {
    await conn.query("DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE code='MANAGER_IT')");
  }
  await conn.query("DELETE FROM roles WHERE code='MANAGER_IT'");
}

module.exports = { up, down };
