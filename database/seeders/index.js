'use strict';
/**
 * Titik masuk folder seeder.
 *
 * `runSeeders({ only: ['RoleSeeder'] })` menjalankan seeder terpilih;
 * tanpa `only` menjalankan DatabaseSeeder (seluruh data dasar).
 * DemoSeeder tidak termasuk data dasar karena isinya data contoh.
 */
const { DatabaseSeeder, SEEDERS, seedBase } = require('./DatabaseSeeder');
const { DemoSeeder } = require('./DemoSeeder');
const { AdminPasswordSeeder } = require('./AdminPasswordSeeder');

async function runSeeders({ silent = false, adminPassword, only, updateAdmin, password } = {}) {
  const wanted = (only || []).map((n) => n.toLowerCase());
  if (wanted.includes('demoseeder')) {
    const demo = new DemoSeeder({ silent });
    return { ran: ['DemoSeeder'], result: await demo.run() };
  }
  // Seeder khusus ganti password admin — selalu eksplisit, tidak ikut `npm run seed` biasa.
  if (wanted.includes('adminpasswordseeder')) {
    const seeder = new AdminPasswordSeeder({ silent });
    const result = await seeder.run({ password: password || adminPassword });
    return { ran: ['AdminPasswordSeeder'], result };
  }
  return DatabaseSeeder.run({ silent, adminPassword, only, updateAdmin });
}

/** Nama seluruh seeder yang dapat dipilih lewat `--class`. */
function available() {
  return [...DatabaseSeeder.available(), DemoSeeder.name, AdminPasswordSeeder.name];
}

module.exports = { DatabaseSeeder, DemoSeeder, AdminPasswordSeeder, SEEDERS, seedBase, runSeeders, available };
