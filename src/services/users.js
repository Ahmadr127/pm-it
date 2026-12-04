'use strict';
/**
 * Integrasi user & unit dengan `db_user` (aplikasi sistem-user).
 *
 * Sumber kebenaran: db_user.users dan db_user.units. Tidak ada replika lokal.
 * Setelah setiap perubahan, pm-it memanggil API assets_rs untuk menyegarkan
 * replica user/unit yang dipakai fitur PIC dan serah terima.
 */
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const dbUser = require('../config/dbUser');
const assetsApi = require('./assetsApi');

const ROUNDS = 12;

function uniqError(field, message) {
  return Object.assign(new Error(message), { status: 422, errors: { [field]: message } });
}

function usageError(message) {
  return Object.assign(new Error(message), { status: 409 });
}

const SORTS = {
  name: 'u.nama_lengkap',
  nip: 'u.nip',
  username: 'u.username',
  email: 'u.email',
  unit: 'un.nama_unit',
  updated: 'u.updated_at',
};

async function list({ q, unit_id, page = 1, per = 25, sort = 'name', dir = 'asc' } = {}) {
  const where = ['1=1'];
  const params = [];

  const term = String(q || '').trim();
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where.push(`(u.nama_lengkap LIKE ? OR u.nip LIKE ? OR u.username LIKE ? OR u.email LIKE ? OR un.nama_unit LIKE ?)`);
    params.push(like, like, like, like, like);
  }
  if (unit_id) {
    where.push('u.unit_id = ?');
    params.push(unit_id);
  }

  const order = SORTS[sort] || SORTS.name;
  const direction = String(dir).toLowerCase() === 'desc' ? 'DESC' : 'ASC';
  const limit = Math.max(1, Math.min(Number(per) || 25, 200));
  const offset = (Math.max(1, Number(page) || 1) - 1) * limit;

  const [countRow, rows, unitList] = await Promise.all([
    dbUser.one(`SELECT COUNT(*)::int AS total FROM users u LEFT JOIN units un ON un.id = u.unit_id WHERE ${where.join(' AND ')}`, params),
    dbUser.query(
      `SELECT u.id, u.nama_lengkap, u.nip, u.username, u.email, u.unit_id,
              un.kode_unit, un.nama_unit, un.status_unit,
              u.created_at, u.updated_at
         FROM users u LEFT JOIN units un ON un.id = u.unit_id
        WHERE ${where.join(' AND ')}
        ORDER BY ${order} ${direction}, u.id
        LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    ),
    units(),
  ]);

  return { rows, total: countRow ? countRow.total : 0, units: unitList, page: Number(page) || 1, per: limit };
}

async function units() {
  return dbUser.query(
    `SELECT un.id, un.kode_unit, un.nama_unit, un.status_unit,
            COUNT(u.id)::int AS user_count
       FROM units un LEFT JOIN users u ON u.unit_id = un.id
      GROUP BY un.id, un.kode_unit, un.nama_unit, un.status_unit
      ORDER BY un.nama_unit`
  );
}

/**
 * Pilihan unit satu tingkat untuk filter halaman PM (maintenance, jadwal,
 * laporan, dashboard). Sumber utama `db_user.units`; bila basis data user
 * sedang tidak dapat dihubungi, pakai unit kerja lama agar halaman tetap jalan.
 */
async function unitOptions() {
  try {
    const rows = await units();
    return rows.map((u) => ({
      id: u.id,
      name: u.nama_unit,
      department_name: null,
      status: u.status_unit,
      user_count: u.user_count,
      source: 'db_user',
    }));
  } catch (_) {
    return db.query(`SELECT w.id, w.name, d.name AS department_name
                       FROM work_units w JOIN departments d ON d.id=w.department_id
                      WHERE w.deleted_at IS NULL ORDER BY d.name, w.name`);
  }
}

/** Daftar ringkas seluruh user untuk dropdown PIC/filter. */
async function all() {
  return dbUser.query(
    `SELECT u.id, u.nama_lengkap, u.nip, u.username, u.email, u.unit_id,
            un.nama_unit, un.kode_unit
       FROM users u LEFT JOIN units un ON un.id = u.unit_id
      ORDER BY u.nama_lengkap`
  );
}

async function get(id) {
  return dbUser.one(
    `SELECT u.id, u.nama_lengkap, u.nip, u.username, u.email, u.unit_id,
            un.kode_unit, un.nama_unit, un.status_unit, u.created_at, u.updated_at
       FROM users u LEFT JOIN units un ON un.id = u.unit_id
      WHERE u.id = ?`,
    [id]
  );
}

async function assertUnique(fields, excludeId = 0) {
  const checks = [
    ['username', 'Username sudah digunakan.'],
    ['email', 'Email sudah digunakan.'],
    ['nip', 'NIP sudah terdaftar.'],
  ];
  for (const [field, message] of checks) {
    const value = fields[field];
    if (value === undefined || value === null || value === '') continue;
    const row = await dbUser.one(`SELECT id FROM users WHERE ${field} = ? AND id <> ? LIMIT 1`, [value, excludeId || 0]);
    if (row) throw uniqError(field, message);
  }
}

async function assertUnit(unitId) {
  if (!unitId) return null;
  const row = await dbUser.one('SELECT id FROM units WHERE id = ?', [unitId]);
  if (!row) throw uniqError('unit_id', 'Unit tidak ditemukan.');
  return unitId;
}

async function create(data) {
  await assertUnique(data);
  await assertUnit(data.unit_id);
  if (!data.password || String(data.password).length < 8) {
    throw uniqError('password', 'Password minimal 8 karakter.');
  }

  const hash = await bcrypt.hash(String(data.password), ROUNDS);
  const row = await dbUser.one(
    `INSERT INTO users (nama_lengkap, nip, username, email, password, unit_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())
     RETURNING id`,
    [
      data.nama_lengkap,
      data.nip || null,
      data.username,
      data.email,
      hash,
      data.unit_id || null,
    ]
  );
  await syncAssetsUsers();
  return row.id;
}

async function update(id, data) {
  const before = await get(id);
  if (!before) throw Object.assign(new Error('User tidak ditemukan.'), { status: 404 });

  await assertUnique(data, id);
  await assertUnit(data.unit_id);

  let hash = null;
  if (data.password) {
    if (String(data.password).length < 8) throw uniqError('password', 'Password minimal 8 karakter.');
    hash = await bcrypt.hash(String(data.password), ROUNDS);
  }

  await dbUser.query(
    `UPDATE users
        SET nama_lengkap = ?, nip = ?, username = ?, email = ?, unit_id = ?,
            password = COALESCE(?, password), updated_at = NOW()
      WHERE id = ?`,
    [
      data.nama_lengkap,
      data.nip || null,
      data.username,
      data.email,
      data.unit_id || null,
      hash,
      id,
    ]
  );
  await syncAssetsUsers();
  return get(id);
}

/**
 * Hapus user hanya bila tidak lagi dipakai sebagai PIC / riwayat serah terima.
 * Pemeriksaan memakai API assets_rs agar aturan PIC tetap satu sumber.
 */
async function remove(id) {
  const before = await get(id);
  if (!before) throw Object.assign(new Error('User tidak ditemukan.'), { status: 404 });

  let assets;
  let handovers;
  try {
    [assets, handovers] = await Promise.all([
      assetsApi.listAssets({ pic_user_id: id, per_page: 1 }),
      assetsApi.listAllHandovers({ user_id: id, per_page: 1 }),
    ]);
  } catch (err) {
    throw Object.assign(
      new Error(`Tidak dapat memverifikasi pemakaian user karena API assets_rs bermasalah: ${err.message}`),
      { status: 503 }
    );
  }

  if (assets?.meta?.total > 0) {
    throw usageError('User masih menjadi PIC aset. Pindahkan PIC lewat serah terima terlebih dahulu.');
  }
  if (handovers?.meta?.total > 0) {
    throw usageError('User masih memiliki riwayat serah terima aset, sehingga tidak dapat dihapus.');
  }

  await dbUser.query('DELETE FROM users WHERE id = ?', [id]);
  await syncAssetsUsers();
  return before;
}

/**
 * Segarkan replica user/unit di assets_rs. Kegagalan tidak membatalkan CRUD
 * di db_user, tetapi dilaporkan agar admin bisa menjalankan sinkronisasi ulang.
 */
async function syncAssetsUsers() {
  try {
    return await assetsApi.syncUsers();
  } catch (err) {
    return { ok: false, message: err.message };
  }
}

module.exports = { list, units, unitOptions, all, get, create, update, remove, syncAssetsUsers, SORTS };
