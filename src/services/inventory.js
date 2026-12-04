'use strict';
/**
 * Master aset RS (assets_rs) + profil PM lokal.
 *
 * - Data master, PIC, lokasi, dan serah terima selalu dibaca/ditulis lewat API
 *   assets_rs. Tidak ada tabel aset kedua di pm-it.
 * - `pm_asset.assets` hanya menyimpan profil PM (hostname, spesifikasi PC,
 *   kesehatan, jadwal) yang bertaut lewat `external_id`.
 * - Profil dibuat otomatis saat aset dipakai untuk maintenance atau saat
 *   aset baru dibuat dari pm-it.
 */
const db = require('../config/db');
const assetsApi = require('./assetsApi');
const users = require('./users');
const { validate } = require('../utils/validate');

const DEVICE_TYPES = ['Desktop PC', 'Laptop', 'Workstation', 'Lainnya'];
const LOCAL_STATUS = ['Aktif', 'Dipinjamkan', 'Dalam Perbaikan', 'Cadangan', 'Nonaktif'];

const assetSchema = {
  nama_fixed_asset: { label: 'Nama aset', required: true, maxLength: 255 },
  kode_manual: { label: 'Kode aset', maxLength: 255 },
  kode: { label: 'Kode lama', maxLength: 255 },
  asset_number: { label: 'Asset number', maxLength: 255 },
  po: { label: 'Nomor PO', maxLength: 255 },
  serial_number: { label: 'Serial number', maxLength: 255 },
  brand: { label: 'Merek', maxLength: 255 },
  vendor: { label: 'Vendor', maxLength: 255 },
  asset_type_id: { label: 'Tipe aset', type: 'id' },
  location_id: { label: 'Lokasi', type: 'id' },
  status_id: { label: 'Status', type: 'id' },
  condition_id: { label: 'Kondisi', type: 'id' },
  nilai_awal: { label: 'Nilai awal', type: 'decimal', min: 0 },
  efektif_mulai: { label: 'Efektif mulai', type: 'date' },
  taksiran_umur: { label: 'Taksiran umur', type: 'int', min: 1, max: 100, unit: ' tahun' },
  deskripsi: { label: 'Deskripsi', maxLength: 5000 },
  harus_dicek_fisik: { type: 'bool' },
};

function nz(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function truncate(v, n) {
  const s = nz(v);
  return s === null ? null : s.slice(0, n);
}

function toStamp(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : null;
}

function mapDeviceType(api) {
  const text = `${api.tipe || ''} ${api.nama_asset || ''}`.toLowerCase();
  if (/laptop|notebook|netbook/.test(text)) return 'Laptop';
  if (/workstation/.test(text)) return 'Workstation';
  if (/komputer|desktop|all.?in.?one|\bpc\b|cpu/.test(text)) return 'Desktop PC';
  return 'Lainnya';
}

function mapLocalStatus(api) {
  const s = String(api.status || '').toLowerCase();
  if (/tidak\s*aktif|nonaktif|non-aktif/.test(s)) return 'Nonaktif';
  if (/pinjam/.test(s)) return 'Dipinjamkan';
  if (/perbaikan|maintenance|rusak/.test(s)) return 'Dalam Perbaikan';
  if (/cadang/.test(s)) return 'Cadangan';
  return 'Aktif';
}

function displayCode(api) {
  return api.kode_manual || api.kode || api.asset_number || `AST-${api.id}`;
}

function normalize(api, profile) {
  return {
    ...api,
    display_code: displayCode(api),
    display_name: api.nama_asset || displayCode(api),
    profile_id: profile ? profile.id : null,
    profile: profile || null,
    pm: profile ? {
      id: profile.id,
      hostname: profile.hostname,
      device_type: profile.device_type,
      current_health_status: profile.current_health_status,
      last_maintenance_date: profile.last_maintenance_date,
      next_maintenance_date: profile.next_maintenance_date,
      unit_id: profile.unit_id,
      unit_name: profile.unit_name,
      pic_user_id: profile.pic_user_id,
      pic_name: profile.pic_name,
      pic_nip: profile.pic_nip,
      location_label: profile.location_label,
      condition_label: profile.condition_label,
    } : null,
  };
}

function profileFields(api, existing, userId) {
  const fields = {
    external_id: api.id,
    asset_code: truncate(api.kode_manual || api.kode || api.asset_number || `RS-${api.id}`, 50),
    hostname: truncate(api.nama_asset || api.kode_manual || api.kode || `RS-${api.id}`, 100),
    device_type: existing?.device_type || mapDeviceType(api),
    asset_status: existing?.asset_status || mapLocalStatus(api),
    asset_name: truncate(api.nama_asset, 255),
    asset_type: truncate(api.tipe, 255),
    unit_id: api.pic_user?.unit_id || null,
    unit_name: truncate(api.pic_user?.unit, 255),
    pic_user_id: api.pic_user_id || null,
    pic_name: truncate(api.pic_user?.nama_lengkap || api.pic, 255),
    pic_nip: truncate(api.pic_user?.nip, 50),
    location_label: truncate(api.lokasi, 255),
    condition_label: truncate(api.kondisi, 100),
    source_updated_at: toStamp(api.updated_at),
    updated_by: userId || null,
  };
  if (existing) fields.deleted_at = null;
  return fields;
}

/**
 * Pastikan profil PM lokal ada dan sinkron dengan snapshot aset API.
 * Field PC/PM lokal yang sudah diisi tidak ditimpa.
 */
async function ensureProfile(apiAsset, userId) {
  const existing = await db.one('SELECT * FROM assets WHERE external_id = ?', [apiAsset.id]);
  const fields = profileFields(apiAsset, existing, userId);
  if (existing) {
    const cols = Object.keys(fields);
    await db.query(
      `UPDATE assets SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      [...cols.map((c) => fields[c]), existing.id]
    );
    return db.one('SELECT * FROM assets WHERE id = ?', [existing.id]);
  }
  const cols = Object.keys(fields);
  const r = await db.query(
    `INSERT INTO assets (${cols.join(', ')}, created_by) VALUES (${cols.map(() => '?').join(', ')}, ?)`,
    [...cols.map((c) => fields[c]), userId || null]
  );
  return db.one('SELECT * FROM assets WHERE id = ?', [r.insertId]);
}

/** Perbarui snapshot API tanpa membuat profil baru. */
async function refreshProfile(apiAsset, userId) {
  const existing = await db.one('SELECT * FROM assets WHERE external_id = ?', [apiAsset.id]);
  if (!existing) return null;
  return ensureProfile(apiAsset, userId);
}

async function getProfile(externalId) {
  return db.one('SELECT * FROM assets WHERE external_id = ? AND deleted_at IS NULL', [externalId]);
}

async function profilesForExternalIds(ids) {
  const list = [...new Set(ids.map((x) => parseInt(x, 10)).filter((x) => x > 0))];
  if (!list.length) return new Map();
  const rows = await db.query('SELECT * FROM assets WHERE external_id IN (?) AND deleted_at IS NULL', [list]);
  return new Map(rows.map((r) => [Number(r.external_id), r]));
}

async function softDeleteProfile(externalId, userId) {
  const profile = await db.one('SELECT id, asset_code FROM assets WHERE external_id = ?', [externalId]);
  if (!profile) return null;
  await db.transaction(async (t) => {
    await t.query('UPDATE assets SET deleted_at = NOW(), updated_by = ? WHERE id = ?', [userId || null, profile.id]);
    await t.query(
      "UPDATE maintenance_schedules SET status = 'Dibatalkan', notes = CONCAT(COALESCE(notes, ''), ' [aset dihapus dari master]') WHERE asset_id = ? AND status IN ('Terjadwal', 'Ditunda')",
      [profile.id]
    );
  });
  return profile;
}

function assetParams(query) {
  const params = {};
  for (const key of ['q', 'asset_type_id', 'status_id', 'condition_id', 'location_id', 'pic_user_id', 'unit_id', 'date_from', 'date_to', 'pic_status']) {
    if (query[key] !== undefined && query[key] !== null && String(query[key]).trim() !== '') params[key] = query[key];
  }
  params.page = Math.max(parseInt(query.page, 10) || 1, 1);
  params.per_page = Math.min(Math.max(parseInt(query.per_page, 10) || 25, 5), 100);
  return params;
}

async function list(query = {}) {
  const params = assetParams(query);
  const result = await assetsApi.listAssets(params);
  const rows = result.data || [];
  const profiles = await profilesForExternalIds(rows.map((r) => r.id));
  const meta = result.meta || {};
  return {
    rows: rows.map((r) => normalize(r, profiles.get(Number(r.id)))),
    meta,
    pg: {
      page: meta.current_page || params.page,
      per: meta.per_page || params.per_page,
      total: meta.total || 0,
    },
  };
}

async function get(externalId) {
  const result = await assetsApi.getAsset(externalId);
  const profile = await getProfile(externalId);
  return normalize(result.data, profile);
}

async function options() {
  const [master, units, allUsers] = await Promise.all([
    assetsApi.options(),
    users.units(),
    users.all(),
  ]);
  return { ...(master.data || {}), units, users: allUsers };
}

function validateAsset(body) {
  const v = validate(body, assetSchema);
  // Kode aset RS boleh kosong; API akan menyimpan apa adanya.
  v.ok = Object.keys(v.errors).length === 0;
  return v;
}

function payloadFromBody(body) {
  return {
    nama_fixed_asset: nz(body.nama_fixed_asset),
    kode: nz(body.kode),
    kode_manual: nz(body.kode_manual),
    asset_number: nz(body.asset_number),
    po: nz(body.po),
    serial_number: nz(body.serial_number),
    brand: nz(body.brand),
    vendor: nz(body.vendor),
    asset_type_id: body.asset_type_id ? Number(body.asset_type_id) : null,
    location_id: body.location_id ? Number(body.location_id) : null,
    status_id: body.status_id ? Number(body.status_id) : null,
    condition_id: body.condition_id ? Number(body.condition_id) : null,
    nilai_awal: nz(body.nilai_awal) === null ? null : Number(String(body.nilai_awal).replace(',', '.')),
    efektif_mulai: nz(body.efektif_mulai),
    taksiran_umur: nz(body.taksiran_umur) === null ? null : Number(body.taksiran_umur),
    deskripsi: nz(body.deskripsi),
    harus_dicek_fisik: ['1', 'on', 'true', true, 1].includes(body.harus_dicek_fisik),
  };
}

async function create(body, userId) {
  const result = await assetsApi.createAsset(payloadFromBody(body));
  await ensureProfile(result.data, userId);
  return result.data;
}

async function update(externalId, body, userId) {
  const result = await assetsApi.updateAsset(externalId, payloadFromBody(body));
  await refreshProfile(result.data, userId);
  return result.data;
}

async function remove(externalId, userId) {
  const result = await assetsApi.deleteAsset(externalId);
  await softDeleteProfile(externalId, userId);
  return result;
}

async function ensureProfileForExternalId(externalId, userId) {
  const result = await assetsApi.getAsset(externalId);
  return ensureProfile(result.data, userId);
}

async function handovers(externalId, query = {}) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const perPage = Math.min(Math.max(parseInt(query.per_page, 10) || 15, 5), 100);
  const result = await assetsApi.listHandovers(externalId, { page, per_page: perPage });
  return {
    rows: result.data?.handovers || [],
    meta: result.meta || {},
    pg: {
      page: result.meta?.current_page || page,
      per: result.meta?.per_page || perPage,
      total: result.meta?.total || 0,
    },
  };
}

async function handoverOptions() {
  const [master, allUsers] = await Promise.all([assetsApi.handoverOptions(), users.all()]);
  return { ...(master.data || {}), users: allUsers };
}

async function createHandover(externalId, data) {
  const result = await assetsApi.createHandover(externalId, data);
  // Segarkan snapshot PIC di profil lokal (jika sudah ada).
  try {
    const asset = await assetsApi.getAsset(externalId);
    await refreshProfile(asset.data, null);
  } catch (_) { /* profil lokal akan tersusul saat dibuka lagi */ }
  return result;
}

/**
 * Cari aset master lewat API. Aset yang sudah punya profil PM memakai id lokal
 * agar form lama tetap bekerja; aset lain memakai referensi `ext:<external_id>`
 * yang akan diubah menjadi profil saat dipilih/disimpan.
 */
async function searchMaster(q, limit = 30) {
  const term = String(q || '').trim().slice(0, 60);
  const result = await assetsApi.listAssets({ q: term || undefined, per_page: Math.min(Math.max(limit, 5), 100) });
  const rows = result.data || [];
  const profiles = await profilesForExternalIds(rows.map((r) => r.id));
  return rows.map((r) => {
    const p = profiles.get(Number(r.id));
    const code = displayCode(r);
    return {
      id: p ? p.id : `ext:${r.id}`,
      external_id: r.id,
      profile_id: p ? p.id : null,
      asset_code: code,
      hostname: p?.hostname || r.nama_asset || code,
      device_type: p?.device_type || r.tipe || '',
      employee_name: p?.pic_name || r.pic_user?.nama_lengkap || r.pic || '',
      unit_name: p?.unit_name || r.pic_user?.unit || '',
      department_name: null,
      location_name: p?.location_label || r.lokasi || '',
      source: 'api',
    };
  });
}

/** Pencarian lokal (fallback saat API mati / untuk aset lama). */
async function searchLocal(q, limit = 30) {
  const term = String(q || '').trim().slice(0, 60);
  const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const rows = await db.query(
    `SELECT a.id, a.external_id, a.asset_code, a.hostname, a.device_type,
            COALESCE(NULLIF(a.pic_name,''), e.full_name) AS employee_name,
            COALESCE(NULLIF(a.unit_name,''), wu.name) AS unit_name,
            COALESCE(NULLIF(a.location_label,''), l.name) AS location_name,
            d.name AS department_name
       FROM assets a
       LEFT JOIN employees e ON e.id=a.current_employee_id
       LEFT JOIN departments d ON d.id=a.current_department_id
       LEFT JOIN work_units wu ON wu.id=a.current_work_unit_id
       LEFT JOIN locations l ON l.id=a.location_id
      WHERE a.deleted_at IS NULL AND COALESCE(a.asset_status, 'Aktif') <> 'Nonaktif'
        AND (a.asset_code LIKE ? OR a.hostname LIKE ? OR a.inventory_number LIKE ? OR a.serial_number LIKE ?
             OR a.pic_name LIKE ? OR a.unit_name LIKE ? OR a.location_label LIKE ?
             OR e.full_name LIKE ? OR e.nik LIKE ?)
      ORDER BY (a.asset_code = ?) DESC, a.asset_code LIMIT ?`,
    [like, like, like, like, like, like, like, like, like, term, limit]
  );
  return rows.map((r) => ({
    id: r.id,
    external_id: r.external_id || null,
    profile_id: r.id,
    asset_code: r.asset_code,
    hostname: r.hostname || r.asset_code,
    device_type: r.device_type || '',
    employee_name: r.employee_name || '',
    unit_name: r.unit_name || '',
    department_name: r.department_name || '',
    location_name: r.location_name || '',
    source: 'local',
  }));
}

/**
 * Ubah referensi pilihan aset menjadi id profil lokal.
 * Menerima id lokal lama, `ext:<id>`, `ext-<id>`, atau `external:<id>`.
 */
async function resolveLocalAssetId(ref, userId) {
  const s = String(ref || '').trim();
  const m = /^(?:ext|external)[:-](\d+)$/i.exec(s);
  if (m) {
    const existing = await getProfile(Number(m[1]));
    if (existing) return existing.id;
    const profile = await ensureProfileForExternalId(Number(m[1]), userId);
    return profile.id;
  }
  if (/^\d+$/.test(s)) return Number(s);
  return null;
}

/** Jumlah seluruh aset master (untuk dashboard). */
async function countMaster() {
  const result = await assetsApi.listAssets({ page: 1, per_page: 5 });
  return Number(result.meta?.total || 0);
}

module.exports = {
  DEVICE_TYPES,
  LOCAL_STATUS,
  assetSchema,
  validateAsset,
  payloadFromBody,
  list,
  get,
  options,
  create,
  update,
  remove,
  ensureProfile,
  ensureProfileForExternalId,
  getProfile,
  refreshProfile,
  handovers,
  handoverOptions,
  createHandover,
  searchMaster,
  searchLocal,
  resolveLocalAssetId,
  countMaster,
  normalize,
};
