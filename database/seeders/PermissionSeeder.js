'use strict';
const db = require('../../src/config/db');
const { PERMISSIONS } = require('../../src/config/permissions');
const { Seeder } = require('./Seeder');

/** Daftar hak akses aplikasi. Aman diulang: kode unik diperbarui. */
class PermissionSeeder extends Seeder {
  async run() {
    for (const [code, name, group] of PERMISSIONS) {
      await db.upsert('permissions', 'code', { code, name, group_name: group });
    }
  }
}

module.exports = { PermissionSeeder };
