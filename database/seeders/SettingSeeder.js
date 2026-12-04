'use strict';
const db = require('../../src/config/db');
const { Seeder } = require('./Seeder');

/**
 * Pengaturan aplikasi awal.
 *
 * Nilai yang sudah ada TIDAK ditimpa: pengaturan dapat diubah admin lewat menu
 * Pengaturan Sistem dan tidak boleh kembali ke bawaan saat seeder dijalankan.
 */
class SettingSeeder extends Seeder {
  static SETTINGS = [
    ['due_soon_days', '14', 'Jumlah hari sebelum jadwal dianggap "segera jatuh tempo"'],
    ['smart_unavailable_level', 'PERHATIAN', 'Perlakuan bila SMART "Tidak Tersedia": PERHATIAN atau INFO (hanya ditampilkan)'],
    ['health_drop_significant', '5', 'Penurunan health storage (poin %) dibanding pemeriksaan sebelumnya yang dianggap signifikan'],
    ['battery_drop_significant', '10', 'Penurunan battery health (poin %) yang dianggap signifikan'],
    ['temp_rise_significant', '10', 'Kenaikan suhu (°C) dibanding pemeriksaan sebelumnya yang dianggap signifikan'],
    ['approval_mode', 'KRITIS', 'Persetujuan Manager IT: SEMUA, KRITIS (hanya hasil Perhatian/Kritis), atau TIDAK'],
    ['interval_attention_days', '30', 'Interval maksimum (hari) jadwal berikutnya bila hasil evaluasi PERHATIAN'],
    ['interval_critical_days', '7', 'Interval maksimum (hari) jadwal berikutnya bila hasil evaluasi KRITIS'],
    ['auto_followup', '1', 'Buat tindak lanjut otomatis bila ditemukan masalah (1 = ya, 0 = tidak)'],
    ['temp_min_valid', '-10', 'Batas bawah suhu yang dapat diterima input (°C)'],
    ['temp_max_valid', '130', 'Batas atas suhu yang dapat diterima input (°C)'],
    ['password_min_length', '8', 'Panjang minimal password akun'],
    ['password_require_mix', '0', 'Wajib kombinasi huruf besar, kecil & angka (1 = ya, 0 = tidak)'],
    ['company_name', 'RS Azra', 'Nama instansi pada tampilan & laporan'],
    ['public_base_url', '', 'Alamat aplikasi untuk HP / label QR (kosong = otomatis dari IP server)'],
  ];

  async run() {
    for (const [k, v, d] of SettingSeeder.SETTINGS) {
      // INSERT IGNORE juga diterjemahkan otomatis ke ON CONFLICT DO NOTHING di PostgreSQL.
      await db.query('INSERT IGNORE INTO app_settings (setting_key, setting_value, description) VALUES (?,?,?)', [k, v, d]);
    }
  }
}

module.exports = { SettingSeeder };
