import { MigrationInterface, QueryRunner } from 'typeorm';

export class CyclesRobotVirtuels1790850000000 implements MigrationInterface {
  name = 'CyclesRobotVirtuels1790850000000';
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE IF NOT EXISTS cycles_robot_virtuels (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      machine_id uuid NOT NULL REFERENCES machines(id),
      operation_id uuid REFERENCES of_operations(id) ON DELETE SET NULL,
      quantite integer NOT NULL CHECK (quantite BETWEEN 1 AND 100),
      secondes_piece numeric(12,3) NOT NULL CHECK (secondes_piece > 0),
      statut varchar(15) NOT NULL CHECK (statut IN ('BROUILLON','VALIDE','EN_COURS','TERMINE','INTERROMPU')),
      etape_index integer NOT NULL DEFAULT 0 CHECK (etape_index BETWEEN 0 AND 3),
      pieces_terminees integer NOT NULL DEFAULT 0 CHECK (pieces_terminees >= 0 AND pieces_terminees <= quantite),
      contexte jsonb NOT NULL, journal jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now()
    ); CREATE INDEX IF NOT EXISTS idx_cycles_robot_machine ON cycles_robot_virtuels(machine_id, created_at DESC)`);
  }
  async down(q: QueryRunner) { await q.query('DROP TABLE cycles_robot_virtuels'); }
}
