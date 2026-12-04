'use strict';
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('../../src/config/db');
const { Seeder } = require('./Seeder');

/** Kredensial bawaan akun administrator. */
const DEFAULT_USERNAME = 'admin';
const DEFAULT_PASSWORD = 'rsazra';

/**
 * Akun administrator.
 *
 * - **Create**: akun dibuat bila belum ada. Password diambil dari
 *   `adminPassword` (opsi pemanggil), env `ADMIN_INITIAL_PASSWORD`, atau
 *   `DEFAULT_PASSWORD` (`rsazra`).
 * - **Update** (opsional, `update: true`): akun yang sudah ada disetel ulang —
 *   password, role Administrator, aktif kembali, dan kunci login dibuka.
 *   Password hasil setel ulang wajib diganti saat login berikutnya.
 *
 * Reset password sengaja TIDAK ikut berjalan pada `npm run seed` biasa agar
 * password admin produksi tidak tertimpa tanpa sengaja. Jalankan eksplisit:
 *   npm run seed -- --class AdminUserSeeder
 */
class AdminUserSeeder extends Seeder {
  static USERNAME = DEFAULT_USERNAME;
  static PASSWORD = DEFAULT_PASSWORD;

  async run({ adminPassword, update = false } = {}) {
    const username = process.env.ADMIN_USERNAME || DEFAULT_USERNAME;
    const pwd = adminPassword || process.env.ADMIN_INITIAL_PASSWORD || DEFAULT_PASSWORD;
    const fromEnv = Boolean(adminPassword || process.env.ADMIN_INITIAL_PASSWORD);
    const role = await db.one("SELECT id FROM roles WHERE code='ADMIN'");
    if (!role) throw new Error('Role ADMIN belum tersedia. Jalankan RoleSeeder lebih dulu.');

    const existing = await db.one('SELECT id FROM users WHERE username = ?', [username]);
    if (existing) {
      if (!update) return;
      const hash = await bcrypt.hash(pwd, 12);
      await db.query(
        `UPDATE users SET role_id=?, password_hash=?, must_change_password=1, is_active=1,
                failed_attempts=0, locked_until=NULL, password_changed_at=NOW()
          WHERE id=?`,
        [role.id, hash, existing.id]
      );
      this.log(`Akun administrator "${username}" diperbarui: password disetel ulang${fromEnv ? ' dari ADMIN_INITIAL_PASSWORD' : ` ke "${pwd}"`}, akun dibuka, dan wajib ganti password saat login berikutnya.`);
      return;
    }

    const hash = await bcrypt.hash(pwd, 12);
    await db.query(
      'INSERT INTO users (role_id, username, full_name, password_hash, must_change_password, password_changed_at) VALUES (?,?,?,?,1,NOW())',
      [role.id, username, 'Administrator Sistem', hash]
    );

    if (!fromEnv) {
      this.log('\n================================================================');
      this.log(` Akun administrator dibuat.  Username: ${username}`);
      this.log(` Password awal (catat sekarang, tidak ditampilkan lagi): ${pwd}`);
      this.log(' Anda akan diminta mengganti password saat login pertama.');
      this.log('================================================================\n');
    } else {
      this.log('Akun administrator dibuat dengan password dari ADMIN_INITIAL_PASSWORD (wajib diganti saat login pertama).');
    }
  }
}

module.exports = { AdminUserSeeder, DEFAULT_USERNAME, DEFAULT_PASSWORD };
