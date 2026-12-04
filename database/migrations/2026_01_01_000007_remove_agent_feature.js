'use strict';
/**
 * Fitur Agent Hardware dihapus: cabut hak akses terkait. Tabel agent_* dibiarkan
 * (tidak dipakai lagi) agar data historis tidak hilang.
 *
 * `down()` mengembalikan permission dan pemberiannya ke role Administrator,
 * sesuai kondisi sebelum migrasi ini.
 */
const { readSql, runSql, tableExists } = require('./helpers');

const CODE = 'agent.manage';

async function up(conn) {
  await runSql(conn, readSql(conn, '2026_01_01_000007_remove_agent_feature'));
}

async function down(conn) {
  if (!(await tableExists(conn, 'permissions'))) return;
  if (conn.isPg) {
    await conn.query(`INSERT INTO permissions (code, name, group_name) VALUES ('agent.manage', 'Mengelola token & data agent hardware', 'Administrasi') ON CONFLICT DO NOTHING`);
    await conn.query(`INSERT INTO role_permissions (role_id, permission_id)
      SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'agent.manage' WHERE r.code = 'ADMIN' ON CONFLICT DO NOTHING`);
    return;
  }
  await conn.query("INSERT IGNORE INTO permissions (code, name, group_name) VALUES ('agent.manage', 'Mengelola token & data agent hardware', 'Administrasi')");
  await conn.query("INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'agent.manage' WHERE r.code = 'ADMIN'");
}

module.exports = { up, down };
