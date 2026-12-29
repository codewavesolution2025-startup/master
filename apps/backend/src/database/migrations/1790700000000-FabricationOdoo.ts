import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fabrication inspirée d'Odoo (MRP) :
 *
 * Nomenclatures (mrp.bom)
 *  - un article peut avoir PLUSIEURS nomenclatures actives : référence, libellé, séquence (priorité),
 *    type (fabrication, kit, sous-traitance), gamme associée, politique de consommation,
 *    disponibilité requise, délai de fabrication ; sous-produits.
 *  - la contrainte « une seule version validée par article » disparaît.
 *
 * Ordres de fabrication (mrp.production)
 *  - composants propres à l'OF (of_composants) : à consommer / réservé / consommé, modifiables ;
 *  - sous-produits (of_sous_produits), reliquat (of_origine_id), politique de consommation.
 *
 * Gammes (opérations) : instructions, durée manuelle ou calculée sur les derniers OF.
 */
export class FabricationOdoo1790700000000 implements MigrationInterface {
  name = 'FabricationOdoo1790700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      -- ── Nomenclatures : en-tête enrichi ──────────────────────────────────
      ALTER TABLE versions_nomenclature
        ADD COLUMN reference varchar(40),
        ADD COLUMN libelle varchar(150),
        ADD COLUMN type varchar(15) NOT NULL DEFAULT 'FABRICATION'
          CHECK (type IN ('FABRICATION','KIT','SOUS_TRAITANCE')),
        ADD COLUMN sequence int NOT NULL DEFAULT 10,
        ADD COLUMN gamme_id uuid REFERENCES gammes(id) ON DELETE SET NULL,
        ADD COLUMN consommation varchar(15) NOT NULL DEFAULT 'AVERTISSEMENT'
          CHECK (consommation IN ('FLEXIBLE','AVERTISSEMENT','STRICT')),
        ADD COLUMN disponibilite_requise varchar(20) NOT NULL DEFAULT 'TOUS'
          CHECK (disponibilite_requise IN ('TOUS','PREMIERE_OPERATION')),
        ADD COLUMN fournisseur_id uuid REFERENCES fournisseurs(id) ON DELETE SET NULL,
        ADD COLUMN delai_jours int NOT NULL DEFAULT 0 CHECK (delai_jours >= 0),
        ADD COLUMN updated_at timestamp NOT NULL DEFAULT now();
      COMMENT ON COLUMN versions_nomenclature.sequence IS 'Priorité : la nomenclature active de plus petite séquence est proposée par défaut';
      COMMENT ON COLUMN versions_nomenclature.type IS 'FABRICATION = fabriquer ce produit ; KIT = éclaté en composants ; SOUS_TRAITANCE';

      -- Plusieurs nomenclatures actives par article
      DROP INDEX IF EXISTS uq_version_nomenclature_validee;
      CREATE INDEX idx_versions_nomenclature_article ON versions_nomenclature (article_id, statut, sequence);

      -- Reprise : libellé et gamme active de l'article
      UPDATE versions_nomenclature v SET
        libelle = 'Nomenclature v' || v.version,
        gamme_id = (SELECT g.id FROM gammes g WHERE g.article_id = v.article_id AND g.statut = 'ACTIF'
                    ORDER BY g.date_applic DESC NULLS LAST, g.created_at DESC LIMIT 1);

      -- ── Lignes : ordre d'affichage, un composant peut revenir plusieurs fois ──
      ALTER TABLE nomenclatures ADD COLUMN sequence int NOT NULL DEFAULT 10;
      ALTER TABLE nomenclatures DROP CONSTRAINT IF EXISTS nomenclatures_article_parent_composant_id_date_debut_key;

      -- Rattachement automatique : nomenclature active prioritaire (plus petite séquence)
      CREATE OR REPLACE FUNCTION fn_nomenclature_version_auto() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.version_id IS NULL THEN
          SELECT id INTO NEW.version_id
          FROM versions_nomenclature
          WHERE article_id = NEW.article_parent AND statut = 'VALIDEE'
          ORDER BY sequence, version DESC
          LIMIT 1;

          IF NEW.version_id IS NULL THEN
            INSERT INTO versions_nomenclature (article_id, version, statut, date_debut, libelle, commentaire)
            VALUES (
              NEW.article_parent,
              COALESCE((SELECT MAX(version) FROM versions_nomenclature WHERE article_id = NEW.article_parent), 0) + 1,
              'VALIDEE', CURRENT_DATE, 'Nomenclature principale', 'Créée automatiquement à l''ajout d''un composant'
            )
            RETURNING id INTO NEW.version_id;
          END IF;
        END IF;
        RETURN NEW;
      END $$;

      -- fn_lancer_of (ancien lancement) : nomenclature prioritaire si plusieurs actives
      CREATE OR REPLACE FUNCTION fn_nomenclature_par_defaut(p_article uuid) RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT id FROM versions_nomenclature
        WHERE article_id = p_article AND statut = 'VALIDEE'
          AND (date_debut IS NULL OR date_debut <= CURRENT_DATE)
          AND (date_fin IS NULL OR date_fin >= CURRENT_DATE)
        ORDER BY sequence, version DESC LIMIT 1
      $$;

      -- ── Sous-produits de nomenclature ────────────────────────────────────
      CREATE TABLE nomenclature_sous_produits (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        version_id     uuid NOT NULL REFERENCES versions_nomenclature(id) ON DELETE CASCADE,
        article_id     uuid NOT NULL REFERENCES articles(id),
        quantite       numeric(14,6) NOT NULL CHECK (quantite > 0),
        operation_id   uuid REFERENCES operations_gamme(id) ON DELETE SET NULL,
        part_cout_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (part_cout_pct BETWEEN 0 AND 100)
      );
      CREATE INDEX idx_nom_sous_produits ON nomenclature_sous_produits (version_id);

      -- ── Opérations de gamme ──────────────────────────────────────────────
      ALTER TABLE operations_gamme
        ADD COLUMN instructions text,
        ADD COLUMN mode_duree varchar(10) NOT NULL DEFAULT 'MANUEL' CHECK (mode_duree IN ('MANUEL','CALCULE')),
        ADD COLUMN nb_of_calcul int NOT NULL DEFAULT 10 CHECK (nb_of_calcul > 0);

      -- ── Ordres de fabrication ────────────────────────────────────────────
      ALTER TABLE ordres_fabrication
        ADD COLUMN of_origine_id uuid REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
        ADD COLUMN consommation varchar(15) NOT NULL DEFAULT 'AVERTISSEMENT'
          CHECK (consommation IN ('FLEXIBLE','AVERTISSEMENT','STRICT'));
      COMMENT ON COLUMN ordres_fabrication.of_origine_id IS 'Reliquat : OF dont celui-ci reprend la quantité restante';

      CREATE TABLE of_composants (
        id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        of_id                  uuid NOT NULL REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
        article_id             uuid NOT NULL REFERENCES articles(id),
        ligne_nomenclature_id  uuid REFERENCES nomenclatures(id) ON DELETE SET NULL,
        operation_gamme_id     uuid REFERENCES operations_gamme(id) ON DELETE SET NULL,
        sequence               int NOT NULL DEFAULT 10,
        qte_prevue             numeric(14,4) NOT NULL DEFAULT 0 CHECK (qte_prevue >= 0),
        qte_reservee           numeric(14,4) NOT NULL DEFAULT 0 CHECK (qte_reservee >= 0),
        qte_consommee          numeric(14,4) NOT NULL DEFAULT 0 CHECK (qte_consommee >= 0),
        ajoute_manuellement    boolean NOT NULL DEFAULT false,
        created_at             timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_of_composants_of ON of_composants (of_id);
      CREATE INDEX idx_of_composants_article ON of_composants (article_id) WHERE qte_reservee > 0;
      COMMENT ON TABLE of_composants IS 'Composants à consommer par l''OF (générés depuis la nomenclature à la confirmation)';

      CREATE TABLE of_sous_produits (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        of_id          uuid NOT NULL REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
        article_id     uuid NOT NULL REFERENCES articles(id),
        qte_prevue     numeric(14,4) NOT NULL DEFAULT 0,
        qte_produite   numeric(14,4) NOT NULL DEFAULT 0,
        part_cout_pct  numeric(5,2) NOT NULL DEFAULT 0
      );
      CREATE INDEX idx_of_sous_produits_of ON of_sous_produits (of_id);

      ALTER TABLE consommations_mp ADD COLUMN of_composant_id uuid REFERENCES of_composants(id) ON DELETE SET NULL;

      -- Reprise : composants des OF non clos depuis leur nomenclature (figée ou prioritaire)
      INSERT INTO of_composants (of_id, article_id, ligne_nomenclature_id, operation_gamme_id, sequence, qte_prevue, qte_consommee)
      SELECT o.id, n.composant_id, n.id, n.operation_id, n.sequence,
             ROUND(n.qte_avec_perte * o.quantite_prevue / v.quantite_base, 4),
             COALESCE((SELECT SUM(c.qte_reelle) FROM consommations_mp c WHERE c.of_id = o.id AND c.article_id = n.composant_id), 0)
      FROM ordres_fabrication o
      JOIN versions_nomenclature v ON v.id = COALESCE(o.nomenclature_version_id, fn_nomenclature_par_defaut(o.article_id))
      JOIN nomenclatures n ON n.version_id = v.id AND n.actif
      WHERE o.statut NOT IN ('PLANIFIE','CLOS','ANNULE');

      UPDATE ordres_fabrication o SET nomenclature_version_id = fn_nomenclature_par_defaut(o.article_id)
      WHERE o.nomenclature_version_id IS NULL AND o.statut NOT IN ('CLOS','ANNULE');
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE consommations_mp DROP COLUMN IF EXISTS of_composant_id;
      DROP TABLE IF EXISTS of_sous_produits;
      DROP TABLE IF EXISTS of_composants;
      ALTER TABLE ordres_fabrication DROP COLUMN IF EXISTS consommation, DROP COLUMN IF EXISTS of_origine_id;
      ALTER TABLE operations_gamme DROP COLUMN IF EXISTS nb_of_calcul, DROP COLUMN IF EXISTS mode_duree, DROP COLUMN IF EXISTS instructions;
      DROP TABLE IF EXISTS nomenclature_sous_produits;
      DROP FUNCTION IF EXISTS fn_nomenclature_par_defaut(uuid);
      ALTER TABLE nomenclatures DROP COLUMN IF EXISTS sequence;
      DROP INDEX IF EXISTS idx_versions_nomenclature_article;
      ALTER TABLE versions_nomenclature
        DROP COLUMN IF EXISTS updated_at, DROP COLUMN IF EXISTS delai_jours, DROP COLUMN IF EXISTS fournisseur_id,
        DROP COLUMN IF EXISTS disponibilite_requise, DROP COLUMN IF EXISTS consommation, DROP COLUMN IF EXISTS gamme_id,
        DROP COLUMN IF EXISTS sequence, DROP COLUMN IF EXISTS type, DROP COLUMN IF EXISTS libelle, DROP COLUMN IF EXISTS reference;
      -- L'unicité « une version validée par article » n'est rétablie que si les données le permettent
      DO $$ BEGIN
        IF NOT EXISTS (SELECT article_id FROM versions_nomenclature WHERE statut = 'VALIDEE' GROUP BY article_id HAVING count(*) > 1) THEN
          CREATE UNIQUE INDEX uq_version_nomenclature_validee ON versions_nomenclature (article_id) WHERE statut = 'VALIDEE';
        END IF;
      END $$;
      CREATE OR REPLACE FUNCTION fn_nomenclature_version_auto() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        IF NEW.version_id IS NULL THEN
          SELECT id INTO NEW.version_id FROM versions_nomenclature
          WHERE article_id = NEW.article_parent AND statut = 'VALIDEE' LIMIT 1;
          IF NEW.version_id IS NULL THEN
            INSERT INTO versions_nomenclature (article_id, version, statut, date_debut, commentaire)
            VALUES (NEW.article_parent,
              COALESCE((SELECT MAX(version) FROM versions_nomenclature WHERE article_id = NEW.article_parent), 0) + 1,
              'VALIDEE', CURRENT_DATE, 'Créée automatiquement à l''ajout d''un composant')
            RETURNING id INTO NEW.version_id;
          END IF;
        END IF;
        RETURN NEW;
      END $f$;
    `);
  }
}
