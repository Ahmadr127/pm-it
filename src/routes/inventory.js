'use strict';
/**
 * Master Aset RS — halaman aset terintegrasi assets_rs.
 *
 * Data master (kode, nama, tipe, lokasi, status, kondisi, PIC) selalu
 * dibaca/ditulis lewat API assets_rs. Profil PM lokal (`pm_asset.assets`)
 * hanya dipakai untuk data khas maintenance dan ditautkan lewat external_id.
 */
const express = require('express');
const multer = require('multer');
const inventory = require('../services/inventory');
const assetsApi = require('../services/assetsApi');
const audit = require('../services/audit');
const exporter = require('../services/exporter');
const uploads = require('../services/uploads');
const { can } = require('../middleware/auth');
const { validate, ValidationError } = require('../utils/validate');
const h = require('../utils/helpers');

const router = express.Router();
const notFound = () => Object.assign(new Error('Aset tidak ditemukan.'), { status: 404 });

const handoverSchema = {
  to_user_id: { label: 'PIC baru', type: 'id', required: true },
  handover_date: { label: 'Tanggal serah terima', type: 'date', required: true },
  location_id: { label: 'Lokasi', type: 'id' },
  condition_id: { label: 'Kondisi', type: 'id' },
  status_id: { label: 'Status aset', type: 'id' },
  notes: { label: 'Catatan', maxLength: 2000 },
};

const attachmentUpload = uploads.handle(multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ok = ['application/pdf', 'image/jpeg', 'image/png'].includes(String(file.mimetype || '').toLowerCase());
    if (!ok) return cb(new ValidationError({ attachment: 'Lampiran harus berupa PDF, JPG, atau PNG.' }));
    return cb(null, true);
  },
}).single('attachment'));

function emptyOptions(error) {
  return {
    error, locations: [], statuses: [], conditions: [], vendors: [], brands: [], types: [], units: [], users: [],
  };
}

async function fetchAll(filters) {
  const per = 100;
  const first = await inventory.list({ ...filters, page: 1, per_page: per });
  const rows = [...first.rows];
  const last = Math.min(Number(first.meta?.last_page) || 1, 100);
  for (let page = 2; page <= last; page += 1) {
    const next = await inventory.list({ ...filters, page, per_page: per });
    if (!next.rows.length) break;
    rows.push(...next.rows);
  }
  return rows;
}

// ---------------- Daftar ----------------
// `/assets` adalah satu halaman aset utama. `/inventory` dipertahankan sebagai
// alias kompatibilitas dan selalu diarahkan ke `/assets` (mempertahankan query).
router.get('/', can('asset.view'), async (req, res) => {
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  return res.redirect(302, `/assets${qs}`);
});

// ---------------- Ekspor ----------------
router.get('/export.:fmt', can('asset.export'), async (req, res) => {
  if (!['csv', 'xlsx'].includes(req.params.fmt)) throw notFound();
  const rows = await fetchAll(req.query);
  const cols = [
    { header: 'Kode', key: 'display_code', width: 22 },
    { header: 'Nama Aset', key: 'nama_asset', width: 36 },
    { header: 'Tipe', key: 'tipe', width: 20 },
    { header: 'Lokasi', key: 'lokasi', width: 30 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Kondisi', key: 'kondisi', width: 16 },
    { header: 'PIC', key: 'pic', width: 28 },
    { header: 'Unit PIC', key: 'pic_unit', width: 24 },
    { header: 'Nilai Awal', key: 'nilai_awal', width: 16 },
    { header: 'Efektif Mulai', key: 'efektif_mulai', width: 14 },
    { header: 'Taksiran Umur (thn)', key: 'taksiran_umur', width: 16 },
    { header: 'Serial Number', key: 'serial_number', width: 22 },
    { header: 'Merek', key: 'brand', width: 18 },
    { header: 'Vendor', key: 'vendor', width: 20 },
  ];
  const data = rows.map((r) => ({ ...r, pic_unit: r.pic_user?.unit || '' }));
  await audit.log(req, 'EXPORT', { entity: 'fixed_asset', description: `Ekspor ${data.length} aset dari assets_rs` });
  const name = `master-aset-${h.today()}.${req.params.fmt}`;
  if (req.params.fmt === 'csv') return exporter.send(res, exporter.toCsv(cols, data), name, 'csv');
  return exporter.send(
    res,
    await exporter.toXlsx([{ name: 'Master Aset', title: 'Master Aset RS (assets_rs)', columns: cols, rows: data }], { by: req.user.full_name }),
    name,
    'xlsx'
  );
});

// ---------------- Form tambah/ubah ----------------
router.get('/new', can('asset.create'), async (req, res) => {
  res.render('inventory/form', {
    title: 'Tambah Aset RS',
    mode: 'create',
    asset: {},
    opts: await inventory.options(),
  });
});

router.get('/:id/edit', can('asset.update'), async (req, res) => {
  const asset = await inventory.get(req.params.id);
  res.render('inventory/form', {
    title: `Ubah ${asset.display_name}`,
    mode: 'edit',
    asset,
    opts: await inventory.options(),
  });
});

router.post('/', can('asset.create'), async (req, res) => {
  const v = inventory.validateAsset(req.body);
  if (!v.ok) throw new ValidationError(v.errors);
  const asset = await inventory.create(req.body, req.user.id);
  await audit.log(req, 'CREATE', {
    entity: 'fixed_asset',
    id: asset.id,
    description: `Aset ${asset.kode_manual || asset.kode || asset.id} dibuat di assets_rs dari pm-it`,
    after: asset,
  });
  res.done(`Aset ${asset.kode_manual || asset.kode || asset.nama_asset} berhasil dibuat di master aset.`, `/inventory/${asset.id}`);
});

router.post('/:id', can('asset.update'), async (req, res) => {
  const before = await inventory.get(req.params.id);
  const v = inventory.validateAsset(req.body);
  if (!v.ok) throw new ValidationError(v.errors);
  const asset = await inventory.update(before.id, req.body, req.user.id);
  await audit.log(req, 'UPDATE', {
    entity: 'fixed_asset',
    id: before.id,
    description: `Aset ${asset.kode_manual || asset.kode || asset.id} diubah di assets_rs dari pm-it`,
    ...audit.diff(before, asset),
  });
  res.done(`Aset ${asset.kode_manual || asset.kode || asset.nama_asset} berhasil diperbarui.`, `/inventory/${asset.id}`);
});

router.post('/:id/delete', can('asset.delete'), async (req, res) => {
  const before = await inventory.get(req.params.id);
  await inventory.remove(req.params.id, req.user.id);
  await audit.log(req, 'DELETE', {
    entity: 'fixed_asset',
    id: before.id,
    description: `Aset ${before.display_code} dihapus dari assets_rs`,
    before,
  });
  res.done(`Aset ${before.display_code} berhasil dihapus dari master aset.`, '/inventory');
});

// ---------------- Detail ----------------
router.get('/:id', can('asset.view'), async (req, res) => {
  const asset = await inventory.get(req.params.id);
  let handovers = { rows: [], pg: { page: 1, per: 10, total: 0 } };
  let handoverError = null;
  try {
    handovers = await inventory.handovers(asset.id, { page: req.query.hpage, per_page: 10 });
  } catch (err) {
    handoverError = err.message;
  }
  res.render('inventory/show', {
    title: asset.display_name,
    asset,
    handovers,
    handoverError,
    assetWebUrl: assetsApi.assetWebUrl(asset.id),
    mappingPicUrl: assetsApi.mappingPicWebUrl(),
  });
});

// ---------------- Serah terima ----------------
router.get('/:id/handover/new', can('asset.update'), async (req, res) => {
  const asset = await inventory.get(req.params.id);
  res.render('inventory/handover', {
    title: `Serah Terima ${asset.display_code}`,
    asset,
    opts: await inventory.handoverOptions(),
    values: {
      handover_date: h.today(),
      location_id: asset.location_id,
      condition_id: asset.condition_id,
      status_id: asset.status_id,
    },
  });
});

router.post('/:id/handovers', can('asset.update'), attachmentUpload, async (req, res) => {
  const v = validate(req.body, handoverSchema);
  if (!v.ok) throw new ValidationError(v.errors);

  const asset = await inventory.get(req.params.id);
  const form = new FormData();
  for (const key of ['to_user_id', 'handover_date', 'location_id', 'condition_id', 'status_id', 'notes']) {
    if (v.data[key] !== null && v.data[key] !== undefined && v.data[key] !== '') form.set(key, String(v.data[key]));
  }
  if (req.file) {
    form.set('attachment', new Blob([req.file.buffer], { type: req.file.mimetype }), req.file.originalname);
  }

  const result = await inventory.createHandover(asset.id, form);
  const nomor = result?.data?.document_number || '';
  await audit.log(req, 'HANDOVER', {
    entity: 'fixed_asset',
    id: asset.id,
    description: `Serah terima ${nomor || asset.display_code} dibuat lewat assets_rs`,
  });
  res.done(result?.message || 'Serah terima berhasil dibuat.', `/inventory/${asset.id}`);
});

// Unduh lampiran serah terima lewat API (token tidak pernah sampai ke browser).
router.get('/handovers/:hid/attachment', can('asset.view'), async (req, res) => {
  const upstream = await assetsApi.fetchAttachment(req.params.hid);
  const disposition = upstream.headers.get('content-disposition') || '';
  const match = /filename\*?=(?:UTF-8''|"?)([^";]+)/i.exec(disposition);
  let name = match ? decodeURIComponent(match[1].replace(/"/g, '')) : `lampiran-serah-terima-${req.params.hid}`;
  name = name.replace(/[^\w.\-]/g, '_');
  const buf = Buffer.from(await upstream.arrayBuffer());
  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buf);
});

module.exports = router;
