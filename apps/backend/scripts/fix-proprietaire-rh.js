/* eslint-disable */
// ═══════════════════════════════════════════════════════════════════════════
// Donne au compte de l'application (DB_USER du .env) la propriété des tables et
// types RH créés par rh.sql avec un autre compte (souvent postgres).
// Nécessaire avant la migration RhOrganisation si elle affiche
// « doit être le propriétaire de la table employes ».
//
// Usage (depuis apps/backend, psql n'est pas nécessaire) :
//   node scripts/fix-proprietaire-rh.js                → se connecte avec le compte postgres
//   node scripts/fix-proprietaire-rh.js monAdmin       → autre compte administrateur
// Le mot de passe est demandé (ou variable d'environnement PGPASSWORD).
// Sans risque : ne modifie aucune donnée.
// ═══════════════════════════════════════════════════════════════════════════
const { join } = require('path');
const readline = require('readline');
require('dotenv').config({ path: join(__dirname, '../.env') });
const { Client } = require('pg');

const TABLES = ['employes', 'presences', 'conges', 'competences', 'employe_competences',
  'formations', 'employe_formations', 'fiches_paie'];
const TYPES = ['statut_employe', 'type_contrat', 'statut_conge', 'type_absence', 'niveau_competence', 'statut_formation'];

const demander = (question) => new Promise((ok) => {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question(question, (r) => { rl.close(); ok(r); });
});

(async () => {
  const role = process.env.DB_USER || 'postgres';
  const base = process.env.DB_NAME || 'supply_chain';
  const admin = process.argv[2] || 'postgres';
  console.log(`Base : ${base} — compte de l'application : ${role} — connexion avec : ${admin}`);
  if (role === admin) {
    console.log(`Le compte de l'application est déjà « ${admin} ». Indiquez le compte propriétaire des tables : node scripts/fix-proprietaire-rh.js <compte>`);
  }
  const password = process.env.PGPASSWORD || await demander(`Mot de passe de ${admin} : `);

  const c = new Client({
    host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT || '5432', 10),
    user: admin, password, database: base,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  });
  await c.connect();
  const id = (n) => c.escapeIdentifier(n);
  let n = 0;
  for (const t of TABLES) {
    const r = await c.query(`SELECT tableowner FROM pg_tables WHERE schemaname = current_schema() AND tablename = $1`, [t]);
    if (!r.rows.length) continue;
    if (r.rows[0].tableowner === role) { console.log(`  table ${t} : déjà à ${role}`); continue; }
    await c.query(`ALTER TABLE ${id(t)} OWNER TO ${id(role)}`);
    console.log(`  table ${t} : ${r.rows[0].tableowner} → ${role}`); n++;
  }
  for (const t of TYPES) {
    const r = await c.query(`SELECT pg_get_userbyid(typowner) AS owner FROM pg_type WHERE typname = $1 AND typnamespace = current_schema()::regnamespace`, [t]);
    if (!r.rows.length || r.rows[0].owner === role) continue;
    await c.query(`ALTER TYPE ${id(t)} OWNER TO ${id(role)}`);
    console.log(`  type ${t} : ${r.rows[0].owner} → ${role}`); n++;
  }
  await c.end();
  console.log(n ? `\n✓ ${n} objet(s) transféré(s). Relancez : npm run typeorm -- migration:run -d src/database/data-source.ts`
                : `\n✓ Rien à changer.`);
})().catch((e) => {
  console.error(`\n✗ ${e.message}`);
  if (/password authentication|authentification/i.test(e.message)) console.error('  Mot de passe incorrect pour ce compte.');
  if (/doit être le propriétaire|must be owner|permission/i.test(e.message)) console.error('  Ce compte n\'a pas les droits : utilisez le compte administrateur (postgres) ou le propriétaire actuel des tables.');
  process.exit(1);
});
