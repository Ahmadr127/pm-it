'use strict';
const bcrypt = require('bcryptjs');
const db = require('../../src/config/db');
const { Seeder } = require('./Seeder');
const { DEFAULT_PASSWORD } = require('./AdminUserSeeder');

/**
 * Seeder khusus mengganti password akun administrator.
 *
 * Dijalankan eksplisit (BUKAN bagian `DatabaseSeeder` bawaan agar `npm run seed`
 * biasa tidak menimpa password admin secara diam-diam):
 *   npm run seed -- --class AdminPasswordSeeder
 *
 * Target password diambil dari (urutan prioritas):
 *   1. argumen `password` (dari kode pemanggil)
 *   2. env `ADMIN_PASSWORD`
 *   3. env `ADMIN_INITIAL_PASSWORD`
 *   4. `DEFAULT_PASSWORD` (`rsazra`)
 *
 * Username: argumen `username`, env `ADMIN_USERNAME`, atau `admin`.
 *
 * Setelah password diganti, `must_change_password = 1`, akun diaktifkan kembali,
 * dan kunci login (`failed_attempts`, `locked_until`) direset. Artinya pengguna
 * WAJIB membuat password baru saat login berikutnya — password seeder ini hanya
 * sandi sementara masuk.
 *
 * Catatan keamanan: jangan commit nilai password nyata ke repository; lewatkan
 * lewat env `ADMIN_PASSWORD`, dan hapus `DEFAULT_PASSWORD` di produksi.
 */
class AdminPasswordSeeder extends Seeder {
  static USERNAME = 'admin';

  async run({ username, password, mustChangePassword = true } = {}) {
    const user = username || process.env.ADMIN_USERNAME || AdminPasswordSeeder.USERNAME;
    const pwd = password || process.env.ADMIN_PASSWORD || process.env.ADMIN_INITIAL_PASSWORD || DEFAULT_PASSWORD;

    const admin = await db.one('SELECT id, username FROM users WHERE username = ?', [user]);
    if (!admin) throw new Error(`Akun "${user}" tidak ditemukan. Jalankan AdminUserSeeder/npm run seed lebih dulu.`);

    const role = await db.one("SELECT id FROM roles WHERE code='ADMIN'");
    if (!role) throw new Error('Role ADMIN belum tersedia. Jalankan RoleSeeder lebih dulu.');

    const hash = await bcrypt.hash(pwd, 12);
    await db.query(
      `UPDATE users SET role_id=?, password_hash=?, must_change_password=?, is_active=1,
              failed_attempts=0, locked_until=NULL, password_changed_at=NOW()
        WHERE id=?`,
      [role.id, hash, mustChangePassword ? 1 : 0, admin.id]
    );

    // Jangan pernah menampilkan password di log. Cukup konfirmasi perubahan.
    this.log(`Password akun "${user}" diganti.${mustChangePassword ? ' Wajib ganti password saat login berikutnya.' : ''}`);
    return { username: user };
  }
}

module.exports = { AdminPasswordSeeder };
