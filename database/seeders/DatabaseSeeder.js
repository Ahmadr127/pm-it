'use strict';
/**
 * Data dasar yang WAJIB ada agar aplikasi dapat dipakai (bukan data contoh).
 * Dipisah per seeder agar dapat dijalankan sendiri-sendiri:
 *   npm run seed -- --class PermissionSeeder
 *   npm run seed -- --class RoleSeeder --class AdminUserSeeder
 */
const { PermissionSeeder } = require('./PermissionSeeder');
const { RoleSeeder } = require('./RoleSeeder');
const { AdminUserSeeder } = require('./AdminUserSeeder');
const { SettingSeeder } = require('./SettingSeeder');
const { HardwareThresholdSeeder } = require('./HardwareThresholdSeeder');
const { MaintenanceIntervalSeeder } = require('./MaintenanceIntervalSeeder');
const { TaskDefinitionSeeder } = require('./TaskDefinitionSeeder');

// Urutan penting: permission & role lebih dulu, akun admin terakhir.
const SEEDERS = [
  PermissionSeeder,
  RoleSeeder,
  AdminUserSeeder,
  SettingSeeder,
  HardwareThresholdSeeder,
  MaintenanceIntervalSeeder,
  TaskDefinitionSeeder,
];

class DatabaseSeeder {
  /**
   * Jalankan seeder dasar.
   * @param {{silent?: boolean, adminPassword?: string, only?: string[], updateAdmin?: boolean}} opts
   *   `only` berisi nama kelas seeder yang ingin dijalankan (kosong = semua).
   *   `updateAdmin` menyetel ulang password admin; bila tidak diisi, hanya
   *   berlaku ketika AdminUserSeeder diminta eksplisit lewat `only`.
   */
  static async run({ silent = false, adminPassword, only, updateAdmin } = {}) {
    const log = (...a) => { if (!silent) console.log(...a); };
    const wanted = only && only.length ? new Set(only.map((n) => n.toLowerCase())) : null;
    const chosen = SEEDERS.filter((S) => !wanted || wanted.has(S.name.toLowerCase()));
    if (wanted) {
      const found = new Set(chosen.map((S) => S.name.toLowerCase()));
      const missing = [...wanted].filter((n) => !found.has(n));
      if (missing.length) throw new Error(`Seeder tidak ditemukan: ${missing.join(', ')}`);
    }
    // Menjalankan AdminUserSeeder secara eksplisit = permintaan menyetel ulang admin.
    const resetAdmin = updateAdmin === undefined ? Boolean(wanted && wanted.has('adminuserseeder')) : Boolean(updateAdmin);
    for (const S of chosen) {
      const isAdmin = S.name === 'AdminUserSeeder';
      await new S({ silent }).run(isAdmin ? { adminPassword, update: resetAdmin } : { adminPassword });
      log(`  ✓ ${S.name}`);
    }
    log('Seeder data dasar selesai.');
    return { ran: chosen.map((S) => S.name) };
  }

  /** Nama seluruh seeder yang tersedia (untuk pesan bantuan). */
  static available() {
    return SEEDERS.map((S) => S.name);
  }
}

/** Pintasan kompatibilitas untuk pemanggil lama: `seedBase({ silent })`. */
async function seedBase(opts = {}) {
  return DatabaseSeeder.run(opts);
}

module.exports = { DatabaseSeeder, SEEDERS, seedBase };
