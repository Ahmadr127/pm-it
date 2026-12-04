'use strict';
const db = require('../../src/config/db');
const { Seeder } = require('./Seeder');

/**
 * Threshold awal evaluasi hardware.
 *
 * Nilai ini CONTOH KEBIJAKAN dan wajib ditinjau admin sesuai datasheet
 * produsen. Karena itu seeder hanya mengisi saat tabel masih kosong — threshold
 * yang sudah disesuaikan tidak boleh ditimpa.
 */
class HardwareThresholdSeeder extends Seeder {
  static THRESHOLDS = [
    // parameter, device_type, interface, warning, critical, direction, notes
    ['CPU_TEMP', null, null, 85, 95, 'HIGHER_IS_WORSE', 'Umum; sesuaikan dengan Tjmax prosesor (Intel/AMD) & kondisi beban'],
    ['CPU_TEMP', 'Laptop', null, 90, 98, 'HIGHER_IS_WORSE', 'Laptop umumnya berjalan lebih panas; cek spesifikasi produsen'],
    ['SSD_TEMP', null, 'NVMe', 65, 75, 'HIGHER_IS_WORSE', 'NVMe umumnya throttling ±70–80°C; cek datasheet model'],
    ['SSD_TEMP', null, 'SATA', 60, 70, 'HIGHER_IS_WORSE', 'SSD SATA umumnya spesifikasi operasi 0–70°C'],
    ['SSD_TEMP', null, null, 60, 70, 'HIGHER_IS_WORSE', 'Default SSD bila antarmuka tidak diketahui'],
    ['HDD_TEMP', null, null, 50, 55, 'HIGHER_IS_WORSE', 'HDD umumnya spesifikasi operasi 0/5–60°C'],
    ['SSD_HEALTH', null, null, 90, 70, 'LOWER_IS_WORSE', '>90 indikasi baik; 70–90 pantau; <70 evaluasi penggantian'],
    ['HDD_HEALTH', null, null, 90, 70, 'LOWER_IS_WORSE', '>90 indikasi baik; 70–90 pantau; <70 evaluasi penggantian'],
    ['BATTERY_HEALTH', null, null, 80, 60, 'LOWER_IS_WORSE', 'Persentase full charge capacity terhadap design capacity'],
  ];

  async run() {
    const count = await db.one('SELECT COUNT(*) c FROM hardware_thresholds');
    if (Number(count.c)) return;
    for (const [p, dt, itf, w, c, dir, notes] of HardwareThresholdSeeder.THRESHOLDS) {
      await db.query('INSERT INTO hardware_thresholds (parameter, device_type, interface, warning_value, critical_value, direction, reference, notes) VALUES (?,?,?,?,?,?,?,?)',
        [p, dt, itf, w, c, dir, 'Contoh kebijakan awal — tinjau sesuai datasheet produsen', notes]);
    }
  }
}

module.exports = { HardwareThresholdSeeder };
