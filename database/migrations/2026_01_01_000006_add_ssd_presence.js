'use strict';
/**
 * Pilihan "Ada SSD / Tidak Ada SSD" (sama seperti HDD).
 * TIDAK_ADA berarti tidak ada baris SSD (NULL, bukan 0%).
 */
const { readSql, runSql, dropColumn } = require('./helpers');

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000006_add_ssd_presence'));
}

async function down(conn) {
  await dropColumn(conn, 'maintenance_records', 'ssd_presence');
}

module.exports = { up, down };
