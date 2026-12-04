'use strict';
/**
 * Seeder data dasar (wajib, bukan data dummy): role, hak akses, akun admin awal,
 * threshold awal, interval, pengaturan, dan checklist.
 *
 * Implementasi tiap bagian ada di `database/seeders/`:
 *   node database/seed.js                          -> seluruh data dasar
 *   node database/seed.js --class RoleSeeder       -> seeder tertentu
 *   node database/seed.js --class RoleSeeder --class AdminUserSeeder
 *   node database/seed.js --class AdminUserSeeder  -> setel ulang akun admin (password rsazra)
 *   node database/seed.js --class AdminPasswordSeeder -> ganti password admin (env ADMIN_PASSWORD / default rsazra)
 *   node database/seed.js --list                   -> daftar seeder
 *   node database/seed.js --class DemoSeeder       -> muat data demonstrasi
 */
const { runSeeders, available } = require('./seeders');

async function seedBase({ silent = false, adminPassword, only, updateAdmin, password } = {}) {
  return runSeeders({ silent, adminPassword, only, updateAdmin, password });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    console.log('Seeder tersedia:');
    for (const n of available()) console.log(`  - ${n}`);
    process.exit(0);
  }
  const only = args.reduce((acc, a, i) => {
    if (a === '--class' && args[i + 1]) acc.push(args[i + 1]);
    else if (a.startsWith('--class=')) acc.push(a.slice(8));
    return acc;
  }, []);
  const updateAdmin = args.includes('--update-admin') ? true : undefined;
  // `--password` sengaja tidak di-log; baca juga env ADMIN_PASSWORD di seeder.
  const pwIdx = args.indexOf('--password');
  const password = pwIdx >= 0 ? args[pwIdx + 1] : (args.find((a) => a.startsWith('--password=')) || '').split('=')[1] || undefined;
  seedBase({ only, updateAdmin, password })
    .then(() => process.exit(0))
    .catch((e) => { console.error('Seeder gagal:', e.message); process.exit(1); });
}

module.exports = { seedBase, runSeeders, available };
