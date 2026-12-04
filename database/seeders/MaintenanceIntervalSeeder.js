'use strict';
const db = require('../../src/config/db');
const { Seeder } = require('./Seeder');

/** Interval maintenance bawaan per jenis perangkat (dapat diubah admin). */
class MaintenanceIntervalSeeder extends Seeder {
  static INTERVALS = [
    ['Desktop PC', 'Triwulanan', 90], ['Laptop', 'Triwulanan', 90],
    ['Workstation', 'Bulanan', 60], ['Lainnya', 'Semesteran', 180],
  ];

  async run() {
    for (const [t, it, days] of MaintenanceIntervalSeeder.INTERVALS) {
      await db.query('INSERT IGNORE INTO maintenance_intervals (device_type, interval_type, interval_days) VALUES (?,?,?)', [t, it, days]);
    }
  }
}

module.exports = { MaintenanceIntervalSeeder };
