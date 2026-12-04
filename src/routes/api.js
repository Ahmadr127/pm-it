'use strict';
const express = require('express');
const db = require('../config/db');
const A = require('../services/assets');
const assetsApi = require('../services/assetsApi');
const inventory = require('../services/inventory');
const { can, has } = require('../middleware/auth');
const h = require('../utils/helpers');

const router = express.Router();

// Pencarian aset untuk dropdown. `master=1` mencari ke API assets_rs lebih
// dulu (form maintenance/jadwal), lalu jatuh ke profil lokal bila API mati.
router.get('/assets/search', can('asset.view', 'maintenance.create', 'employee.manage', 'schedule.manage'), async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  // Default ke master aset terintegrasi (API) bila tersedia, agar select perangkat
  // bisa memilih aset dari assets_rs walau frontend lama belum kirim master=1.
  // Pakai local=1 untuk memaksa pencarian profil PM lokal saja.
  const forceLocal = req.query.local === '1' || req.query.master === '0';
  const wantMaster = !forceLocal && (req.query.master === '1' || req.query.source === 'api' || assetsApi.isConfigured());
  if (wantMaster && assetsApi.isConfigured()) {
    try {
      const items = await inventory.searchMaster(q, 30);
      return res.json({ ok: true, items, source: 'api' });
    } catch (err) {
      console.warn('[api/assets/search] master gagal, fallback lokal:', err.message);
      const items = await inventory.searchLocal(q, 30);
      return res.json({ ok: true, items, source: 'local', warning: `Master aset tidak dapat dihubungi: ${err.message}` });
    }
  }
  const items = await inventory.searchLocal(q, 30);
  res.json({ ok: true, items, source: 'local' });
});

// Data perangkat + pengguna aktif untuk auto-fill form maintenance (read-only).
// Menerima id profil lokal atau referensi aset master `ext:<id>`.
router.get('/assets/:id/context', can('maintenance.create', 'maintenance.update'), async (req, res) => {
  const id = await inventory.resolveLocalAssetId(req.params.id, req.user.id);
  if (!id) return res.status(404).json({ ok: false, message: 'Aset tidak ditemukan.' });
  const ctx = await A.maintenanceContext(id);
  if (!ctx) return res.status(404).json({ ok: false, message: 'Aset tidak ditemukan.' });
  res.json({ ok: true, asset: ctx });
});

// Pencarian cepat di topbar: perangkat (kode, nama, serial, IP, pengguna, ruangan, lokasi, unit) & pengguna PC
router.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  if (q.length < 2) return res.json({ ok: true, q, assets: [], employees: [] });
  const like = `%${h.likeEscape(q)}%`;
  const [assets, employees] = await Promise.all([
    has(req.user, 'asset.view') ? db.query(
      `SELECT a.id, a.asset_code, a.hostname, a.device_type, a.current_health_status AS health,
              COALESCE(NULLIF(a.pic_name,''), e.full_name) AS employee_name,
              COALESCE(NULLIF(a.location_label,''), l.name) AS loc_name, aa.room,
              COALESCE(NULLIF(a.unit_name,''), w.name) AS unit_name
         FROM assets a
         LEFT JOIN employees e ON e.id=a.current_employee_id
         LEFT JOIN locations l ON l.id=a.location_id
         LEFT JOIN work_units w ON w.id=a.current_work_unit_id
         LEFT JOIN asset_assignments aa ON aa.asset_id=a.id AND aa.is_current=1 AND aa.assignment_role='PENGGUNA_UTAMA'
        WHERE a.deleted_at IS NULL
          AND (a.asset_code LIKE ? OR a.hostname LIKE ? OR COALESCE(a.serial_number,'') LIKE ? OR COALESCE(a.ip_address,'') LIKE ?
               OR COALESCE(a.pic_name,'') LIKE ? OR COALESCE(e.full_name,'') LIKE ? OR COALESCE(aa.room,'') LIKE ?
               OR COALESCE(a.location_label,'') LIKE ? OR COALESCE(l.name,'') LIKE ? OR COALESCE(a.unit_name,'') LIKE ? OR COALESCE(w.name,'') LIKE ?)
        ORDER BY (a.asset_code = ?) DESC, (a.asset_code LIKE ?) DESC, a.asset_code LIMIT 8`,
      [like, like, like, like, like, like, like, like, like, like, like, q, `${h.likeEscape(q)}%`]) : [],
    has(req.user, 'employee.view') ? db.query(
      `SELECT e.id, e.full_name, e.nik, w.name AS unit_name,
              (SELECT COUNT(*) FROM asset_assignments x WHERE x.employee_id=e.id AND x.is_current=1) AS device_count
         FROM employees e LEFT JOIN work_units w ON w.id=e.work_unit_id
        WHERE e.deleted_at IS NULL AND (e.full_name LIKE ? OR e.nik LIKE ?) ORDER BY e.full_name LIMIT 5`, [like, like]) : [],
  ]);
  res.json({
    ok: true, q,
    assets: assets.map((a) => ({ id: a.id, code: a.asset_code, name: h.deviceName(a.asset_code, a.hostname, a.device_type), type: a.device_type, health: a.health,
      sub: [a.employee_name, [a.loc_name, a.room].filter(Boolean).join(' · ') || a.unit_name].filter(Boolean).join(' — ') })),
    employees: employees.map((e) => ({ id: e.id, name: e.full_name, sub: [e.nik, e.unit_name, e.device_count ? `${e.device_count} perangkat` : null].filter(Boolean).join(' · ') })),
  });
});

module.exports = router;
