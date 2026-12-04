'use strict';
/**
 * Form maintenance memakai SATU kolom unggahan "Dokumentasi" (foto, screenshot,
 * PDF). Kategori lama tetap diterima agar lampiran lama tidak berubah.
 */
const { readSql, runSql } = require('./helpers');

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000005_single_documentation'));
}

async function down(conn) {
  if (conn.isPg) {
    await conn.query('ALTER TABLE maintenance_attachments DROP CONSTRAINT IF EXISTS chk_maintenance_attachments_category');
    await conn.query("ALTER TABLE maintenance_attachments ALTER COLUMN category SET DEFAULT 'FOTO_SEBELUM'");
    await conn.query(`ALTER TABLE maintenance_attachments ADD CONSTRAINT chk_maintenance_attachments_category
      CHECK (category IN ('FOTO_SEBELUM','FOTO_SESUDAH','SCREENSHOT_STORAGE','DOKUMEN_PDF','BUKTI_SPAREPART'))`);
    return;
  }
  await conn.query(`ALTER TABLE maintenance_attachments
    MODIFY category ENUM('FOTO_SEBELUM','FOTO_SESUDAH','SCREENSHOT_STORAGE','DOKUMEN_PDF','BUKTI_SPAREPART') NOT NULL DEFAULT 'FOTO_SEBELUM'`);
}

module.exports = { up, down };
