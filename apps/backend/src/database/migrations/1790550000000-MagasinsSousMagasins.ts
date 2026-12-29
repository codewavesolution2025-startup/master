import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Magasins et sous-magasins : Site → Magasin → Sous-magasin (niveaux illimités) → Emplacement.
 *
 * - Table `magasins` hiérarchique (parent_id), typée (MP, PF, quarantaine, bord de ligne…).
 * - `emplacements.magasin_id` : rattachement d'un emplacement à un magasin.
 * - Reprise : un magasin par zone d'emplacement existante (MP, PF, QUARANTAINE, RECEPTION…).
 * - Vue `v_stock_emplacement` : stock par article, site, emplacement et magasin
 *   (la vue matérialisée mv_stock_actuel, par site, reste inchangée).
 */
export class MagasinsSousMagasins1790550000000 implements MigrationInterface {
  name = 'MagasinsSousMagasins1790550000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE magasins (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code            varchar(30)  NOT NULL UNIQUE,
        nom             varchar(100) NOT NULL,
        site_id         uuid NOT NULL REFERENCES sites(id),
        parent_id       uuid REFERENCES magasins(id) ON DELETE RESTRICT,
        type            varchar(20)  NOT NULL DEFAULT 'AUTRE'
                        CHECK (type IN ('MP','PF','EN_COURS','QUARANTAINE','BORD_DE_LIGNE','REBUT','EXPEDITION','RECEPTION','AUTRE')),
        atelier_id      uuid REFERENCES ateliers(id) ON DELETE SET NULL,
        responsable_id  uuid REFERENCES utilisateurs(id) ON DELETE SET NULL,
        actif           boolean NOT NULL DEFAULT true,
        created_at      timestamp NOT NULL DEFAULT now(),
        updated_at      timestamp NOT NULL DEFAULT now(),
        CHECK (parent_id IS NULL OR parent_id <> id)
      );
      CREATE INDEX idx_magasins_site ON magasins (site_id);
      CREATE INDEX idx_magasins_parent ON magasins (parent_id);
      COMMENT ON TABLE magasins IS 'Magasins et sous-magasins (hiérarchie illimitée via parent_id)';

      ALTER TABLE emplacements ADD COLUMN magasin_id uuid REFERENCES magasins(id) ON DELETE SET NULL;
      CREATE INDEX idx_emplacements_magasin ON emplacements (magasin_id);

      -- Reprise : un magasin par couple (site, zone) existant
      INSERT INTO magasins (code, nom, site_id, type)
      SELECT DISTINCT ON (e.site_id, z.zone)
             left('MAG-' || s.code || '-' || z.zone, 30),
             CASE z.zone
               WHEN 'MP' THEN 'Magasin matières premières'
               WHEN 'PF' THEN 'Magasin produits finis'
               WHEN 'QUARANTAINE' THEN 'Zone quarantaine'
               WHEN 'RECEPTION' THEN 'Zone réception'
               ELSE 'Magasin ' || z.zone END || ' ' || s.code,
             e.site_id,
             CASE WHEN z.zone IN ('MP','PF','EN_COURS','QUARANTAINE','BORD_DE_LIGNE','REBUT','EXPEDITION','RECEPTION')
                  THEN z.zone ELSE 'AUTRE' END
      FROM emplacements e
      JOIN sites s ON s.id = e.site_id
      CROSS JOIN LATERAL (SELECT upper(COALESCE(NULLIF(btrim(e.zone), ''), 'GENERAL')) AS zone) z
      ORDER BY e.site_id, z.zone;

      UPDATE emplacements e SET magasin_id = m.id
      FROM sites s, magasins m
      WHERE s.id = e.site_id
        AND m.code = left('MAG-' || s.code || '-' || upper(COALESCE(NULLIF(btrim(e.zone), ''), 'GENERAL')), 30);

      -- Stock par emplacement (mouvements sans emplacement = « non affecté »)
      CREATE VIEW v_stock_emplacement AS
      SELECT m.article_id, m.site_id, m.emplacement_id, e.magasin_id, m.lot_id,
             SUM(m.quantite * m.sens) FILTER (WHERE m.type_mouvement <> 'RESERVATION') AS stock_physique,
             SUM(m.quantite * m.sens) AS stock_net
      FROM mouvements_stock m
      LEFT JOIN emplacements e ON e.id = m.emplacement_id
      GROUP BY m.article_id, m.site_id, m.emplacement_id, e.magasin_id, m.lot_id;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP VIEW IF EXISTS v_stock_emplacement;
      ALTER TABLE emplacements DROP COLUMN IF EXISTS magasin_id;
      DROP TABLE IF EXISTS magasins;
    `);
  }
}
