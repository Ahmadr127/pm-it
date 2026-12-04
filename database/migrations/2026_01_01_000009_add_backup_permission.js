'use strict';
/**
 * Hak akses menu Backup Data (bawaan hanya Administrator).
 */
const { readSql, runSql, tableExists } = require('./helpers');

const CODE = 'backup.manage';

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000009_add_backup_permission'));
}

async function down(conn) {
  if (!(await tableExists(conn, 'permissions'))) return;
  await conn.query('DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code=?)', [CODE]);
  await conn.query('DELETE FROM permissions WHERE code=?', [CODE]);
}

module.exports = { up, down };
