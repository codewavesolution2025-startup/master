const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('ts-node').register({ project: path.join(__dirname, '../tsconfig.json') });
const { Client } = require('pg');
const { Replanifications1790900000000 } = require('../src/database/migrations/1790900000000-Replanifications');

async function main() {
  const host = process.env.DB_HOST || 'localhost';
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error('Migration locale uniquement');
  const db = new Client({ host, port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USER || 'supplychain',
    password: process.env.DB_PASS || 'supplychain', database: process.env.DB_NAME || 'supply_chain' });
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(hashtext('replanifications-migration'))");
    await new Replanifications1790900000000().up(db);
    const table = (await db.query("SELECT to_regclass('typeorm_migrations') AS nom")).rows[0].nom;
    if (table) await db.query(`INSERT INTO typeorm_migrations (timestamp, name)
      SELECT $1::bigint, $2::varchar WHERE NOT EXISTS (SELECT 1 FROM typeorm_migrations WHERE name=$2::varchar)`,
      [1790900000000, 'Replanifications1790900000000']);
    await db.query('COMMIT');
    console.log('Structure des replanifications disponible.');
  } catch (e) { await db.query('ROLLBACK'); throw e; }
  finally { await db.end(); }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
