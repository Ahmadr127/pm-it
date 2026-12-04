'use strict';
/**
 * Menu Pengaturan Data (unit kerja, lokasi kerja, kode aset) untuk
 * Administrator & Manager IT.
 */
const { readSql, runSql, tableExists } = require('./helpers');

const CODE = 'data.settings';

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000010_add_data_settings_permission'));
}

async function down(conn) {
  if (!(await tableExists(conn, 'permissions'))) return;
  await conn.query('DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code=?)', [CODE]);
  await conn.query('DELETE FROM permissions WHERE code=?', [CODE]);
}

module.exports = { up, down };
