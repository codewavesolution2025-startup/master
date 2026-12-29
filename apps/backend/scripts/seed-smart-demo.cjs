// Démonstration locale de supervision, sans équipement physique.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const { Client } = require('pg');
const { randomBytes, createHash } = require('crypto');

async function main() {
  const host = process.env.DB_HOST || 'localhost';
  if (!['localhost', '127.0.0.1', '::1'].includes(host)) throw new Error('Démonstration réservée à PostgreSQL local');
  const db = new Client({ host, port: Number(process.env.DB_PORT || 5432), user: process.env.DB_USER || 'supplychain', password: process.env.DB_PASS || 'supplychain', database: process.env.DB_NAME || 'supply_chain' });
  await db.connect();
  try {
    await db.query('BEGIN');
    const site = (await db.query('SELECT id FROM sites WHERE code = $1 AND actif = true', ['USINE-A'])).rows[0];
    if (!site) throw new Error('Site de test USINE-A introuvable');
    async function obtain(table, code, sql, args) {
      const existing = (await db.query(`SELECT id FROM ${table} WHERE code = $1`, [code])).rows[0];
      return existing || (await db.query(sql, args)).rows[0];
    }
    const atelier = await obtain('ateliers', 'ATL-DEMO', 'INSERT INTO ateliers (code, nom, site_id, type) VALUES ($1,$2,$3,$4) RETURNING id', ['ATL-DEMO', 'Atelier robotique DEMO', site.id, 'Démonstration']);
    const poste = await obtain('postes_charge', 'POST-DEMO', 'INSERT INTO postes_charge (code, libelle, site_id, atelier_id) VALUES ($1,$2,$3,$4) RETURNING id', ['POST-DEMO', 'Cellule robotisée DEMO', site.id, atelier.id]);
    const type = await obtain('types_machine', 'ROBOT-DEMO', 'INSERT INTO types_machine (code, libelle) VALUES ($1,$2) RETURNING id', ['ROBOT-DEMO', 'Robot industriel de démonstration']);
    const machine = await obtain('machines', 'ROB-DEMO-001', 'INSERT INTO machines (code, nom, type_machine_id, poste_charge_id) VALUES ($1,$2,$3,$4) RETURNING id', ['ROB-DEMO-001', 'Cellule robotisée simulée', type.id, poste.id]);
    const connection = (await db.query('SELECT protocole FROM connexions_machine WHERE machine_id = $1', [machine.id])).rows[0];
    if (connection && connection.protocole !== 'SIMULATEUR') throw new Error('Machine déjà connectée à un équipement réel');
    if (!connection) {
      const tokenHash = createHash('sha256').update(randomBytes(32)).digest('hex');
      await db.query('INSERT INTO connexions_machine (machine_id, protocole, cadence_nominale, jeton) VALUES ($1,$2,$3,$4)', [machine.id, 'SIMULATEUR', 600, tokenHash]);
    }
    await db.query('COMMIT');
    console.log('Machine simulée ROB-DEMO-001 prête.');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { await db.end(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
