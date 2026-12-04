'use strict';
/**
 * Pengguna & Unit — data langsung dari db_user (sistem-user).
 *
 * Login aplikasi tetap memakai tabel users lokal; modul ini hanya mengelola
 * master user/PIC yang dipakai aset dan serah terima.
 */
const express = require('express');
const audit = require('../services/audit');
const users = require('../services/users');
const assetsApi = require('../services/assetsApi');
const exporter = require('../services/exporter');
const { can } = require('../middleware/auth');
const { validate, ValidationError } = require('../utils/validate');
const h = require('../utils/helpers');

const router = express.Router();

const schema = {
  nama_lengkap: { label: 'Nama lengkap', required: true, maxLength: 255 },
  nip: { label: 'NIP', maxLength: 50 },
  username: { label: 'Username / akun', required: true, maxLength: 255 },
  email: { label: 'Email', required: true, type: 'email' },
  unit_id: { label: 'Unit', type: 'id' },
  password: { label: 'Password' },
  password_confirmation: { label: 'Konfirmasi password' },
};

function validateUser(body, { creating }) {
  const v = validate(body, schema);
  if (creating && !v.data.password) v.errors.password = 'Password wajib diisi.';
  if (v.data.password && String(v.data.password).length < 8) {
    v.errors.password = 'Password minimal 8 karakter.';
  }
  if (v.data.password !== v.data.password_confirmation) {
    v.errors.password_confirmation = 'Konfirmasi password tidak sama.';
  }
  if (!creating && !v.data.password) {
    delete v.data.password;
    delete v.data.password_confirmation;
  }
  v.ok = Object.keys(v.errors).length === 0;
  return v;
}

router.get('/', can('employee.view'), async (req, res) => {
  const { page, per } = h.paging(req.query, 25);
  const sort = ['name', 'nip', 'username', 'email', 'unit', 'updated'].includes(req.query.sort) ? req.query.sort : 'name';
  const dir = String(req.query.dir).toLowerCase() === 'desc' ? 'desc' : 'asc';
  const data = await users.list({ q: req.query.q, unit_id: req.query.unit_id, page, per, sort, dir });
  res.render('users/index', {
    title: 'Pengguna & Unit',
    rows: data.rows,
    pg: { page: data.page, per: data.per, total: data.total },
    units: data.units,
  });
});

router.get('/export.:fmt', can('employee.view'), async (req, res) => {
  if (!['csv', 'xlsx'].includes(req.params.fmt)) throw Object.assign(new Error('Format tidak dikenal'), { status: 404 });
  const data = await users.list({ q: req.query.q, unit_id: req.query.unit_id, per: 200, page: 1, sort: req.query.sort, dir: req.query.dir });
  const cols = [
    { header: 'NIP', key: 'nip', width: 18 },
    { header: 'Nama', key: 'nama_lengkap', width: 32 },
    { header: 'Username', key: 'username', width: 20 },
    { header: 'Email', key: 'email', width: 30 },
    { header: 'Kode Unit', key: 'kode_unit', width: 14 },
    { header: 'Unit', key: 'nama_unit', width: 24 },
  ];
  await audit.log(req, 'EXPORT', { entity: 'db_user', description: `Ekspor ${data.rows.length} pengguna` });
  const name = `pengguna-${h.today()}.${req.params.fmt}`;
  if (req.params.fmt === 'csv') return exporter.send(res, exporter.toCsv(cols, data.rows), name, 'csv');
  return exporter.send(
    res,
    await exporter.toXlsx([{ name: 'Pengguna', title: 'Data Pengguna (db_user)', columns: cols, rows: data.rows }], { by: req.user.full_name }),
    name,
    'xlsx'
  );
});

router.get('/:id', can('employee.view'), async (req, res) => {
  const user = await users.get(req.params.id);
  if (!user) throw Object.assign(new Error('Pengguna tidak ditemukan.'), { status: 404 });

  let assets = [];
  let assetError = null;
  try {
    const result = await assetsApi.listAssets({ pic_user_id: user.id, per_page: 100 });
    assets = result.data || [];
  } catch (err) {
    assetError = err.message;
  }

  res.render('users/show', {
    title: user.nama_lengkap,
    pengguna: user,
    assets,
    assetError,
    assetWebUrl: assetsApi.assetWebUrl,
    units: await users.units(),
  });
});

router.post('/', can('employee.manage'), async (req, res) => {
  const v = validateUser(req.body, { creating: true });
  if (!v.ok) throw new ValidationError(v.errors);
  const id = await users.create(v.data);
  await audit.log(req, 'CREATE', {
    entity: 'db_user',
    id,
    description: `Pengguna ${v.data.nama_lengkap} ditambahkan ke db_user`,
    after: { ...v.data, password: undefined, password_confirmation: undefined },
  });
  res.done('Pengguna ditambahkan ke db_user.', `/users/${id}`);
});

router.post('/:id', can('employee.manage'), async (req, res) => {
  const before = await users.get(req.params.id);
  if (!before) throw Object.assign(new Error('Pengguna tidak ditemukan.'), { status: 404 });
  const v = validateUser(req.body, { creating: false });
  if (!v.ok) throw new ValidationError(v.errors);
  const after = await users.update(before.id, v.data);
  await audit.log(req, 'UPDATE', {
    entity: 'db_user',
    id: before.id,
    description: `Pengguna ${after.nama_lengkap} diubah di db_user`,
    ...audit.diff(before, after),
  });
  res.done('Data pengguna diperbarui di db_user.', `/users/${before.id}`);
});

router.post('/:id/delete', can('employee.manage'), async (req, res) => {
  const before = await users.remove(req.params.id);
  await audit.log(req, 'DELETE', {
    entity: 'db_user',
    id: before.id,
    description: `Pengguna ${before.nama_lengkap} dihapus dari db_user`,
    before,
  });
  res.done('Pengguna dihapus dari db_user.', '/users');
});

module.exports = router;
