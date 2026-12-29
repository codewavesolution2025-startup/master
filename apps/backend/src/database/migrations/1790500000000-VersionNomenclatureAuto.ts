import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Rattache automatiquement toute nouvelle ligne de nomenclature à la version
 * VALIDEE de l'article parent (création de la version 1 si l'article n'en a pas).
 *
 * Sans cela, une ligne ajoutée depuis l'écran Nomenclatures (version_id vide)
 * serait ignorée au lancement des OF, qui ne lisent que la version figée.
 */
export class VersionNomenclatureAuto1790500000000 implements MigrationInterface {
  name = 'VersionNomenclatureAuto1790500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION fn_nomenclature_version_auto() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.version_id IS NULL THEN
          SELECT id INTO NEW.version_id
          FROM versions_nomenclature
          WHERE article_id = NEW.article_parent AND statut = 'VALIDEE';

          IF NEW.version_id IS NULL THEN
            INSERT INTO versions_nomenclature (article_id, version, statut, date_debut, commentaire)
            VALUES (
              NEW.article_parent,
              COALESCE((SELECT MAX(version) FROM versions_nomenclature WHERE article_id = NEW.article_parent), 0) + 1,
              'VALIDEE', CURRENT_DATE, 'Créée automatiquement à l''ajout d''un composant'
            )
            RETURNING id INTO NEW.version_id;
          END IF;
        END IF;
        RETURN NEW;
      END;
      $$;

      CREATE TRIGGER trg_nomenclature_version_auto
        BEFORE INSERT ON nomenclatures
        FOR EACH ROW EXECUTE FUNCTION fn_nomenclature_version_auto();

      -- Lignes déjà créées sans version depuis la première migration
      INSERT INTO versions_nomenclature (article_id, version, statut, date_debut, commentaire)
      SELECT DISTINCT n.article_parent, 1, 'VALIDEE', CURRENT_DATE, 'Créée automatiquement (reprise)'
      FROM nomenclatures n
      WHERE n.version_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM versions_nomenclature v WHERE v.article_id = n.article_parent);

      UPDATE nomenclatures n SET version_id = v.id
      FROM versions_nomenclature v
      WHERE n.version_id IS NULL AND v.article_id = n.article_parent AND v.statut = 'VALIDEE';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER IF EXISTS trg_nomenclature_version_auto ON nomenclatures;
      DROP FUNCTION IF EXISTS fn_nomenclature_version_auto();
    `);
  }
}
