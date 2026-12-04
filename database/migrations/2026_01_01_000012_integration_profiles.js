'use strict';
/**
 * Integrasi profil PM dengan assets_rs.
 *
 * - `assets` tetap menjadi tabel profil PM lokal (bukan master aset RS).
 * - `external_id` menunjuk ke db_asset.fixed_assets.id.
 * - Kolom snapshot aset/unit/PIC dipakai untuk filter, laporan, dan riwayat
 *   ketika API assets_rs tidak dapat dihubungi.
 */
const {
  addColumn, dropColumn, dropConstraintIfExists, indexExists, constraintExists,
} = require('./helpers');

const COLUMNS = [
  ['external_id', 'BIGINT NULL'],
  ['asset_name', 'VARCHAR(255) NULL'],
  ['asset_type', 'VARCHAR(255) NULL'],
  ['unit_id', 'BIGINT NULL'],
  ['unit_name', 'VARCHAR(255) NULL'],
  ['pic_user_id', 'BIGINT NULL'],
  ['pic_name', 'VARCHAR(255) NULL'],
  ['pic_nip', 'VARCHAR(50) NULL'],
  ['location_label', 'VARCHAR(255) NULL'],
  ['condition_label', 'VARCHAR(100) NULL'],
  ['source_updated_at', 'TIMESTAMP NULL'],
];

// Unique lama tidak berlaku karena `fixed_assets.kode` di assets_rs tidak unik
// (contoh: banyak "FAPUK/"). external_id yang menjadi kunci profil.
const OLD_UNIQUE = ['uq_assets_code', 'uq_assets_inventory', 'assets_asset_code_key', 'assets_inventory_number_key'];

async function up(conn) {
  // 1. Kolom profil PM.
  for (const [col, def] of COLUMNS) await addColumn(conn, 'assets', col, def);

  // 2. Lepas unique lama.
  for (const name of OLD_UNIQUE) await dropConstraintIfExists(conn, 'assets', name);

  // 3. Kolom wajib lama dilonggarkan agar profil dapat dibuat dari aset RS yang
  //    tidak memiliki hostname/tipe PC.
  for (const col of ['asset_code', 'hostname', 'device_type', 'asset_status']) {
    try {
      if (conn.isPg) await conn.query(`ALTER TABLE assets ALTER COLUMN ${col} DROP NOT NULL`);
      else await conn.query(`ALTER TABLE assets MODIFY ${col} NULL`);
    } catch (_) { /* sudah nullable / dialek tidak mendukung */ }
  }

  // 4. Index pencarian & penggabungan dengan data API.
  if (conn.isPg) {
    await conn.query('CREATE UNIQUE INDEX IF NOT EXISTS uq_assets_external_id ON assets (external_id) WHERE external_id IS NOT NULL');
    await conn.query('CREATE INDEX IF NOT EXISTS idx_assets_pic_user_id ON assets (pic_user_id)');
    await conn.query('CREATE INDEX IF NOT EXISTS idx_assets_unit_id ON assets (unit_id)');
    await conn.query('CREATE INDEX IF NOT EXISTS idx_assets_external_code ON assets (asset_code)');
    return;
  }
  if (!(await indexExists(conn, 'assets', 'uq_assets_external_id'))) await conn.query('CREATE UNIQUE INDEX uq_assets_external_id ON assets (external_id)');
  if (!(await indexExists(conn, 'assets', 'idx_assets_pic_user_id'))) await conn.query('CREATE INDEX idx_assets_pic_user_id ON assets (pic_user_id)');
  if (!(await indexExists(conn, 'assets', 'idx_assets_unit_id'))) await conn.query('CREATE INDEX idx_assets_unit_id ON assets (unit_id)');
  if (!(await indexExists(conn, 'assets', 'idx_assets_external_code'))) await conn.query('CREATE INDEX idx_assets_external_code ON assets (asset_code)');
}

async function down(conn) {
  // Profil PM bertaut ke aset RS: baris hasil integrasi dihapus agar tautan
  // yang menggantung tidak tertinggal, lalu kolom/index-nya dilepas.
  await conn.query('DELETE FROM assets WHERE external_id IS NOT NULL');
  if (conn.isPg) {
    for (const idx of ['uq_assets_external_id', 'idx_assets_pic_user_id', 'idx_assets_unit_id', 'idx_assets_external_code']) {
      await conn.query(`DROP INDEX IF EXISTS ${idx}`);
    }
  } else {
    for (const idx of ['uq_assets_external_id', 'idx_assets_pic_user_id', 'idx_assets_unit_id', 'idx_assets_external_code']) {
      if (await indexExists(conn, 'assets', idx)) await conn.query(`ALTER TABLE assets DROP INDEX ${idx}`);
    }
  }
  for (const [col] of COLUMNS.slice().reverse()) await dropColumn(conn, 'assets', col);
  // Unique lama tidak dipulihkan: datanya mungkin sudah berisi kode kembar.
  if (await constraintExists(conn, 'assets', 'uq_assets_external_id')) {
    await dropConstraintIfExists(conn, 'assets', 'uq_assets_external_id');
  }
}

module.exports = { up, down };
