'use strict';
const db = require('../../src/config/db');
const { Seeder } = require('./Seeder');

/** Checklist pekerjaan maintenance bawaan (dapat dinonaktifkan admin). */
class TaskDefinitionSeeder extends Seeder {
  static TASKS = [
    ['FAN_CLEAN', 'Cleaning fan', 'SEMUA'],
    ['HEATSINK_CLEAN', 'Cleaning heatsink', 'SEMUA'],
    ['THERMAL_PASTE', 'Penggantian thermal paste', 'SEMUA'],
    ['DUST_INTERNAL', 'Pembersihan debu internal', 'SEMUA'],
    ['KEYBOARD_CASING', 'Pembersihan keyboard dan casing', 'SEMUA'],
    ['CABLE_CHECK', 'Pemeriksaan kabel power dan data', 'SEMUA'],
    ['USB_PORT', 'Pemeriksaan port USB', 'SEMUA'],
    ['AIRFLOW', 'Pemeriksaan kipas dan airflow', 'SEMUA'],
    ['PHYSICAL', 'Pemeriksaan kondisi fisik', 'SEMUA'],
    ['CHARGER', 'Pemeriksaan adaptor dan charger laptop', 'LAPTOP'],
    ['PERIPHERAL', 'Pemeriksaan fungsi printer/peripheral (jika relevan)', 'SEMUA'],
  ];

  async run() {
    let order = 1;
    for (const [code, name, applies] of TaskDefinitionSeeder.TASKS) {
      await db.query('INSERT IGNORE INTO task_definitions (code, name, applies_to, sort_order) VALUES (?,?,?,?)', [code, name, applies, order++]);
    }
  }
}

module.exports = { TaskDefinitionSeeder };
