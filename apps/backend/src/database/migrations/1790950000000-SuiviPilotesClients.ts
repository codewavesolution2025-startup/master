import { MigrationInterface, QueryRunner } from 'typeorm';

export class SuiviPilotesClients1790950000000 implements MigrationInterface {
  name = 'SuiviPilotesClients1790950000000';
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE IF NOT EXISTS suivi_pilotes_clients (
      deploiement_id uuid PRIMARY KEY REFERENCES deploiements_clients(id) ON DELETE CASCADE,
      avancement integer CHECK (avancement BETWEEN 0 AND 100),
      modules jsonb NOT NULL DEFAULT '{}'::jsonb, mesures jsonb NOT NULL DEFAULT '[]'::jsonb,
      periode_avant text NOT NULL DEFAULT '', periode_apres text NOT NULL DEFAULT '',
      source_mesures text NOT NULL DEFAULT '', accord_diffusion varchar(12) NOT NULL DEFAULT 'INCONNU',
      version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now()
    )`);
  }
  async down(q: QueryRunner) { await q.query('DROP TABLE suivi_pilotes_clients'); }
}
