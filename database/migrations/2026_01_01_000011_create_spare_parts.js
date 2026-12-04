'use strict';
/**
 * Stok spare part sederhana: daftar barang + riwayat masuk / keluar / koreksi,
 * beserta hak aksesnya.
 */
const { readSql, runSql, dropTableIfExists, tableExists } = require('./helpers');

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000011_create_spare_parts'));
}

async function down(conn) {
  await dropTableIfExists(conn, 'spare_part_movements');
  await dropTableIfExists(conn, 'spare_parts');
  if (!(await tableExists(conn, 'permissions'))) return;
  await conn.query("DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('sparepart.view','sparepart.manage'))");
  await conn.query("DELETE FROM permissions WHERE code IN ('sparepart.view','sparepart.manage')");
}

module.exports = { up, down };
