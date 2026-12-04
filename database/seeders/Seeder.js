'use strict';
/**
 * Kelas dasar seeder.
 *
 * Setiap seeder mengekspor objek dengan `run()` (wajib) dan `name` (opsional,
 * untuk pesan/log). Seeder harus aman dijalankan berulang (idempotent) karena
 * `npm run seed` boleh dipanggil kapan saja.
 */
class Seeder {
  constructor({ silent = false } = {}) {
    this.silent = silent;
  }

  /** Log hanya saat tidak senyap. */
  log(...args) {
    if (!this.silent) console.log(...args);
  }

  /** Nama untuk log & pemilihan `--class`. */
  get name() {
    return this.constructor.name;
  }

  async run() {
    throw new Error(`${this.name} belum mengimplementasikan run().`);
  }
}

module.exports = { Seeder };
