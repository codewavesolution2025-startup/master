import { MigrationInterface, QueryRunner } from 'typeorm';

export class Replanifications1790900000000 implements MigrationInterface {
  name = 'Replanifications1790900000000';
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE IF NOT EXISTS propositions_replanification (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), site_id uuid NOT NULL REFERENCES sites(id),
      machine_id uuid NOT NULL REFERENCES machines(id), duree_minutes integer NOT NULL CHECK (duree_minutes BETWEEN 15 AND 480),
      horizon integer NOT NULL CHECK (horizon IN (8,24,48)), instant bigint NOT NULL, empreinte varchar(64) NOT NULL,
      resultat jsonb NOT NULL, statut varchar(12) NOT NULL DEFAULT 'PROPOSEE' CHECK (statut IN ('PROPOSEE','VALIDEE','ANNULEE')),
      cree_par uuid NOT NULL, valide_par uuid, created_at timestamp NOT NULL DEFAULT now(), valide_le timestamp
    ); CREATE INDEX IF NOT EXISTS idx_replanification_site ON propositions_replanification(site_id, created_at DESC)`);
  }
  async down(q: QueryRunner) { await q.query('DROP TABLE propositions_replanification'); }
}
