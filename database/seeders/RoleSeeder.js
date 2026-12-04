'use strict';
const db = require('../../src/config/db');
const { ROLE_DEFAULTS } = require('../../src/config/permissions');
const { Seeder } = require('./Seeder');

/**
 * Role bawaan beserta hak aksesnya.
 *
 * - Role yang belum ada dibuat lengkap dengan permission-nya.
 * - Role Administrator selalu disinkronkan ke SELURUH permission agar hak akses
 *   baru otomatis tersedia.
 * - Role lain tidak diubah saat sudah ada: perubahan hak akses oleh admin
 *   tidak boleh ditimpa setiap kali seeder dijalankan.
 */
class RoleSeeder extends Seeder {
  async run() {
    for (const [code, r] of Object.entries(ROLE_DEFAULTS)) {
      const existing = await db.one('SELECT id FROM roles WHERE code=?', [code]);
      let roleId = existing && existing.id;
      if (!roleId) {
        const res = await db.query('INSERT INTO roles (code, name, description, is_system) VALUES (?,?,?,1)', [code, r.name, r.description]);
        roleId = res.insertId;
        for (const p of r.perms) {
          await db.query('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions WHERE code=?', [roleId, p]);
        }
      } else if (code === 'ADMIN') {
        await db.query('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT ?, id FROM permissions', [roleId]);
      }
    }
  }
}

module.exports = { RoleSeeder };
