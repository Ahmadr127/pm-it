'use strict';
/**
 * Penyederhanaan role: sistem hanya dipakai tim IT.
 *   ADMIN      -> Administrator
 *   SUPERVISOR -> Manager IT (kode MANAGER_IT)
 *   IT_STAFF   -> Staff IT
 * Role USER (portal karyawan) dihapus dan akun karyawan dinonaktifkan.
 *
 * Migrasi data satu arah: `down()` tidak mengembalikan role yang sudah dihapus
 * (baris role lama tidak dapat direkonstruksi tanpa kehilangan riwayat akun).
 */
const { readSql, runSql } = require('./helpers');

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000003_simplify_roles'));
}

async function down() {
  // Sengaja tidak membalik perubahan: role USER beserta akun karyawan sudah
  // dihapus/dinonaktifkan, dan pemulihannya harus lewat backup data.
}

module.exports = { up, down };
