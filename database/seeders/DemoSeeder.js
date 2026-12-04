'use strict';
/**
 * Seeder data demonstrasi (pelatihan / uji coba), BUKAN data operasional.
 *
 * Implementasi pemuatan/penghapusan tetap di `database/demo.js` karena dipakai
 * juga oleh menu Pengaturan Sistem. Seeder ini hanya pembungkus agar data demo
 * dapat dimuat lewat perintah yang sama:
 *   npm run seed -- --class DemoSeeder
 *   npm run demo:load
 */
const { Seeder } = require('./Seeder');

class DemoSeeder extends Seeder {
  async run({ remove = false } = {}) {
    const demo = require('../demo');
    const result = remove ? await demo.remove({ silent: this.silent }) : await demo.load({ silent: this.silent });
    return result;
  }
}

module.exports = { DemoSeeder };
