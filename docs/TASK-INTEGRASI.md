# TASK — Integrasi PM-IT dengan `db_user` dan `assets_rs`

Status: **Fase 0–3 inti selesai; lanjut Fase 4**
Tanggal: 2026-12-04
Aplikasi: `C:\programming\pm-it` (Node.js/Express + PostgreSQL `pm_asset`)

---

## 1. Tujuan

1. Menampilkan daftar pengguna dari `db_user` (nama, NIP, username/akun, unit) dan memakai `db_user` sebagai sumber CRUD pengguna.
2. Menampilkan aset, PIC, pencarian, dan serah terima dari `assets_rs` (`db_asset`) melalui API.
3. Menyatukan data unit menjadi **satu tingkat unit** dari `db_user.units` (tanpa departemen).
4. Menyimpan data khas PM IT (hostname, IP, CPU, RAM, storage, riwayat maintenance, jadwal) di `pm_asset`.
5. Login aplikasi tetap memakai akun IT lokal (`pm_asset.users` + role/permission).

## 2. Keputusan yang sudah dikunci

| Keputusan | Pilihan |
|---|---|
| User pm-it | Hanya field `db_user`: `nama_lengkap`, `nip`, `username`, `email`, `unit_id` |
| CRUD user | CRUD penuh langsung ke `db_user.users` (termasuk password) |
| Unit | Satu tingkat, memakai `db_user.units`; konsep departemen dihapus |
| Cakupan aset | Semua aset `db_asset.fixed_assets` |
| Perubahan aset | pm-it boleh mengubah data aset |
| Integrasi aset | Lewat API `assets_rs`, **tanpa job sinkronisasi** |
| Serah terima | Lewat API `assets_rs` |
| Login | Akun IT lokal `pm_asset.users` |
| PIC teks lama | Memakai hasil Mapping PIC di `assets_rs` |
| Lokasi aset | Memakai master lokasi `assets_rs` |
| Replica user assets_rs | Diperbarui lewat endpoint sync API setelah CRUD user |

### Catatan penafsiran

Pilihan awal “CRUD lokal + sync” dikoreksi oleh pengguna menjadi **“pm-it bisa ubah data, pakai API”**.
Karena itu:

- Master aset **tidak diduplikasi** menjadi tabel aset kedua.
- Semua baca/tulis master aset, lokasi, PIC, dan serah terima memakai API `assets_rs`.
- Tabel `pm_asset.assets` dipakai sebagai **profil PM lokal** yang bertaut ke `fixed_assets.id` lewat `external_id`, bukan sebagai master aset.
- Tidak ada cron/trigger sinkronisasi aset. Setiap aksi memanggil API.
- Setelah CRUD user di `db_user`, pm-it memanggil `POST /api/sync/users` di `assets_rs` agar replica `db_asset.users/units` langsung terbarui.

## 3. Arsitektur

```
┌─────────────────────────────┐
│ pm-it (Express, pm_asset)   │
│  - login/role/permission    │
│  - profil PM & maintenance  │
│  - jadwal, laporan, spare   │
└──────────┬──────────────────┘
           │
     ┌─────┴─────────────────────────────┐
     │                                   │
     ▼                                   ▼
┌──────────────────┐            ┌──────────────────────────┐
│ db_user (SQL)    │            │ assets_rs API (HTTP)     │
│ users, units     │            │ fixed_assets, handover,  │
│ CRUD user        │            │ users/units replica,     │
│                  │            │ locations, master options│
└──────────────────┘            └────────────┬─────────────┘
                                             │
                                             ▼
                                      db_asset (PostgreSQL)
```

### Kepemilikan data

| Data | Sumber kebenaran | Akses pm-it |
|---|---|---|
| User, NIP, username, email, password, unit | `db_user` | CRUD SQL langsung |
| Unit | `db_user.units` | Baca SQL langsung (kelola di sistem-user) |
| Master aset, tipe, status, kondisi, lokasi | `db_asset` | Baca/tulis lewat API |
| PIC aset | `db_asset.fixed_assets.pic_user_id` | Baca; ubah hanya lewat API serah terima |
| Riwayat serah terima + BAST | `db_asset.asset_handovers` | Baca/tulis lewat API |
| Hostname, IP, CPU, RAM, storage, health | `pm_asset.assets` | CRUD lokal |
| Maintenance, jadwal, spare part, laporan | `pm_asset` | CRUD lokal |

## 4. Aturan bisnis

1. **Hapus user**: hanya boleh jika user tidak lagi menjadi PIC aset di `db_asset` dan tidak punya riwayat serah terima aktif. Jika masih terpakai, tolak dengan pesan yang jelas.
2. **Ganti PIC**: hanya melalui serah terima API. Form edit aset tidak boleh mengubah `pic_user_id`.
3. **PIC teks lama**: ditampilkan apa adanya. Filter user/unit hanya akurat setelah alias dipetakan dan di-apply di `assets_rs`.
4. **Lokasi**: form dan filter aset memakai lokasi `assets_rs`. Lokasi lokal pm-it hanya dipakai untuk data maintenance bila diperlukan.
5. **Aset tanpa profil PM**: tetap tampil di daftar; profil lokal dibuat otomatis saat pertama kali dipakai untuk maintenance/jadwal.
6. **Unit**: semua filter/grouping memakai `unit_id` + `unit_name` dari `db_user`.
7. **Keamanan**: token API assets_rs disimpan di `.env`, tidak pernah dikirim ke browser. Semua panggilan API dari server pm-it.

## 5. Perubahan API assets_rs

Endpoint baru/penyesuaian di `C:\programming\assets_rs`:

| Method | Endpoint | Kegunaan |
|---|---|---|
| GET | `/api/assets` | Tambah filter `pic_user_id`, `unit_id`, `location_id`; hasil menyertakan data PIC + unit |
| GET | `/api/assets/{id}` | Detail lengkap untuk form pm-it |
| POST | `/api/assets` | Buat aset dari pm-it (`manage_fixed_assets`) |
| PUT | `/api/assets/{id}` | Ubah aset dari pm-it (`manage_fixed_assets`) |
| DELETE | `/api/assets/{id}` | Soft delete aset (`manage_fixed_assets`) |
| GET | `/api/master/options` | Tipe, status, kondisi, vendor, brand, lokasi |
| GET | `/api/locations` | Daftar lokasi (bisa juga lewat master options) |
| POST | `/api/sync/users` | Jalankan `UserSyncService::sync()` (`manage_users`) |

Catatan:
- `pic_user_id` tidak diterima pada `PUT /api/assets/{id}`; perubahan PIC hanya lewat handover.
- Resource aset ditambah: `serial_number`, `brand`, `vendor`, `type_id`, `location_id`, `pic_user` (id, nama, NIP, username, unit), `created_at`, `updated_at`.
- API tetap memakai permission yang sama dengan web.

## 6. Fase pekerjaan

### Fase 0 — Fondasi

- [x] Tambah konfigurasi `.env`:
  - `DB_USER_HOST/PORT/NAME/USER/PASSWORD` (default sama dengan DB utama)
  - `ASSETS_API_URL`, `ASSETS_API_TOKEN`, `ASSETS_API_TIMEOUT`
- [x] Tambah pool database kedua `dbUser` (`src/config/dbUser.js`) dengan query/one/transaction.
- [x] Tambah klien API `src/services/assetsApi.js` (timeout, error mapping, JSON, multipart).
- [x] Migrasi integrasi (`database/migrations/2026_01_01_000012_integration_profiles.js`, dijalankan runner migrasi):
  - `assets.external_id BIGINT UNIQUE`
  - `assets.asset_name`, `asset_type`, `unit_id`, `unit_name`, `pic_user_id`, `pic_name`, `condition_label`, `source_updated_at`
  - longgarkan `asset_code`/`hostname`/`device_type` dan hapus unique lama yang tidak cocok dengan data aset RS
  - index untuk `external_id`, `pic_user_id`, `unit_id`
- [x] Update `.env.example` dan dokumentasi konfigurasi.

### Fase 1 — User & unit

- [x] Service `src/services/users.js`: list/search/get/create/update/delete, daftar unit, hash password (bcrypt), cek pemakaian aset.
- [x] Route `/users` untuk pengguna `db_user` (route `/employees` lama sengaja dipertahankan agar test/alur lama tetap jalan):
  - daftar: nama, NIP, username, email, unit
  - tambah/ubah: nama, NIP, username, email, unit, password (opsional saat ubah)
  - hapus: validasi pemakaian aset
  - ekspor CSV/XLSX
- [x] Hapus field PC lama dari form pengguna baru: jabatan, lokasi, ruangan, atasan, status, catatan, penugasan perangkat.
- [x] Halaman detail user: profil + daftar aset dari API (`pic_user_id`).
- [x] Setelah create/update/delete user, panggil `POST /api/sync/users`.
- [x] Ubah label menu menjadi “Pengguna & Unit”.
- [ ] Ganti semua dropdown/filter unit ke `db_user.units` (halaman baru sudah; halaman maintenance/jadwal lama menyusul di Fase 4).
- [ ] Hapus/Nonaktifkan halaman departemen; halaman organisasi menjadi daftar unit read-only + jumlah user.
- [ ] Data Settings: hapus CRUD departemen/unit; sisakan lokasi & pengaturan lain.

### Fase 2 — Master aset via API

- [x] `assetsApi.list/get/create/update/remove/options/locations`.
- [x] Halaman daftar aset `/inventory`: data dari API, filter q/tipe/status/kondisi/lokasi/unit/PIC, pagination.
- [x] Gabungkan dengan profil PM lokal (`external_id`) untuk health, jadwal, dan status PM.
- [x] Form tambah/ubah aset:
  - field master dikirim ke API
  - field PC/PM disimpan di `pm_asset.assets`
  - PIC tidak ada di form edit
- [x] Hapus aset: API delete + nonaktifkan profil lokal.
- [ ] Label QR & scan: encode `external_id`/kode aset, resolve lewat API.
- [ ] Pencarian aset untuk form maintenance/jadwal sepenuhnya memakai API (saat ini jalur `external_id` sudah tersedia).

### Fase 3 — PIC & serah terima

- [x] Detail aset menampilkan PIC dari API + teks PIC lama.
- [x] Riwayat serah terima dari API.
- [x] Form serah terima di pm-it: pilih user dari `db_user`, tanggal, lokasi/kondisi/status, catatan, lampiran.
- [x] Kirim ke `POST /api/assets/{id}/handovers`; refresh detail setelah sukses.
- [ ] Tautan ke halaman Mapping PIC `assets_rs` untuk alias yang belum terpetakan.
- [ ] Hapus alur penugasan perangkat lokal sebagai sumber PIC (jadikan riwayat/snapshot saja).

### Fase 4 — Maintenance, jadwal, laporan, dashboard

- [ ] Ganti join `employees`/`departments`/`work_units` dengan snapshot profil aset + unit dari `db_user`.
- [ ] Form maintenance: pilih aset lewat API; pastikan profil lokal dibuat.
- [ ] Jadwal: filter unit; pembuatan jadwal dari aset API.
- [ ] Laporan: filter unit, grouping unit, tanpa departemen.
- [ ] Dashboard: total aset dari API; statistik PM dari lokal.
- [ ] Scan: hasil menampilkan aset API + riwayat PM lokal.

### Fase 5 — Pembersihan & pengujian

- [ ] Hapus route/view/tabel `departments`, `work_units`, `employees` yang tidak terpakai.
- [ ] Hapus permission `master.*` yang tidak relevan atau sesuaikan.
- [ ] Perbarui test:
  - user CRUD ke db_user (mock/transaction)
  - aset API (mock server)
  - serah terima API
  - filter unit
- [ ] Uji manual end-to-end dengan data live: 331 user, 55 unit, 3.826 aset.
- [ ] Perbarui `docs/ARSITEKTUR.md`, `README.md`, dan panduan instalasi.

## 7. Kriteria penerimaan

1. Halaman pengguna menampilkan 331 user `db_user` dengan unit, username, dan NIP; pencarian nama/NIP/username/unit berfungsi.
2. Tambah/ubah/hapus user dari pm-it langsung terlihat di `db_user`; password baru bisa dipakai login di sistem-user; replica assets_rs ikut terbarui.
3. Halaman aset menampilkan seluruh aset `db_asset` (3.826) dengan pencarian dan filter; PIC tampil dari relasi user atau teks lama.
4. Edit aset dari pm-it tersimpan ke `db_asset`; field PC tetap tersimpan lokal dan tidak hilang.
5. Serah terima dari pm-it membuat nomor BAST, memindahkan PIC, dan menampilkan riwayat dari API.
6. Tidak ada lagi filter departemen; semua filter unit memakai `db_user.units`.
7. Login, role, dan permission IT tetap berjalan seperti sebelumnya.
8. `npm test` lulus setelah test disesuaikan.

## 8. Risiko & mitigasi

| Risiko | Mitigasi |
|---|---|
| assets_rs API mati saat pm-it dipakai | Tampilkan pesan jelas; halaman PM lokal tetap bisa dibuka; retry manual |
| Perubahan skema `db_user` oleh sistem-user | Query memakai kolom yang stabil; validasi error ditampilkan |
| Hapus user yang masih menjadi PIC | Cek `fixed_assets.pic_user_id` dan riwayat handover sebelum hapus |
| Data PIC teks lama belum termapping | Tampilkan teks + status; arahkan ke Mapping PIC assets_rs |
| Dua sumber field aset | Field ownership jelas: master via API, PC/PM lokal |
| Token API bocor | Simpan di `.env` server; jangan expose ke browser; rotasi token |

## 9. Konfigurasi baru

```env
# db_user (sumber user & unit)
DB_USER_HOST=127.0.0.1
DB_USER_PORT=5432
DB_USER_NAME=db_user
DB_USER_USER=postgres
DB_USER_PASSWORD=

# assets_rs API
ASSETS_API_URL=http://127.0.0.1:8000/api
ASSETS_API_TOKEN=
ASSETS_API_TIMEOUT=10000
```

Token dibuat di assets_rs melalui login API dan disimpan sebagai token layanan
(disarankan user teknis dengan permission `manage_fixed_assets` dan
`manage_asset_handovers`; `manage_users` bila perlu lookup/sync user).
