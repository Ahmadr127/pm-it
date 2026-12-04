'use strict';
/**
 * Tabel sesi login.
 *
 * MySQL memakai express-mysql-session yang tidak membuat tabel otomatis, jadi
 * tabelnya dibuat di sini. PostgreSQL memakai connect-pg-simple dengan
 * `createTableIfMissing`, sehingga tidak ada DDL khusus dialek tersebut.
 */
const { readSql, runSql, dropTableIfExists } = require('./helpers');

async function up(conn) {
  const sql = readSql(conn, '2026_01_01_000002_create_sessions');
  if (sql) await runSql(conn, sql);
}

async function down(conn) {
  await dropTableIfExists(conn, 'sessions');
}

module.exports = { up, down };
