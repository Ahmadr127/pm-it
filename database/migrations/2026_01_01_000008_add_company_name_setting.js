'use strict';
/**
 * Nama instansi dapat diatur dari Pengaturan Sistem (menggantikan COMPANY_NAME
 * di .env). Baris pengaturan ini dipertahankan saat rollback karena nilainya
 * mungkin sudah diubah admin.
 */
const { readSql, runSql } = require('./helpers');

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000008_add_company_name_setting'));
}

async function down() {
  // Pengaturan company_name tidak dihapus saat rollback: nilainya data
  // operasional yang diubah lewat menu Pengaturan Sistem.
}

module.exports = { up, down };
