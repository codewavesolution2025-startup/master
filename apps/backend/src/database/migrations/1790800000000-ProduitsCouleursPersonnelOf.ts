import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * 1. Produits finis / semi-finis clairement distingués :
 *    articles.vendable / achetable / fabrique (proposés selon le type, modifiables),
 *    OF enfants (of_parent_id) pour fabriquer les semi-finis d'un OF.
 * 2. Personnel d'un OF : responsable (employé) ; les opérateurs sont sur les ordres de travail.
 * 3. Plasturgie — produits de plusieurs couleurs :
 *    - couleurs (RAL, teinte, clarté pour l'ordre des changements, mélange-maître et dosage) ;
 *    - variantes : articles.modele_id + couleur_id (Seau 10 L → Seau 10 L Rouge, Bleu…) ;
 *    - nomenclature du modèle commune aux variantes ; ligne « matière à colorer » :
 *      le colorant de la couleur est ajouté à l'OF (quantité = matière × dosage) ;
 *    - changement de teinte des presses (temps et purge) pour l'ordonnancement clair → foncé.
 */
export class ProduitsCouleursPersonnelOf1790800000000 implements MigrationInterface {
  name = 'ProduitsCouleursPersonnelOf1790800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      -- ── Couleurs ─────────────────────────────────────────────────────────
      CREATE TABLE couleurs (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code            varchar(20) NOT NULL UNIQUE,
        libelle         varchar(60) NOT NULL,
        code_ral        varchar(20),
        hex             varchar(7) NOT NULL DEFAULT '#CCCCCC' CHECK (hex ~ '^#[0-9A-Fa-f]{6}$'),
        clarte          smallint NOT NULL DEFAULT 5 CHECK (clarte BETWEEN 1 AND 9),
        masterbatch_id  uuid REFERENCES articles(id) ON DELETE SET NULL,
        dosage_pct      numeric(6,3) NOT NULL DEFAULT 0 CHECK (dosage_pct >= 0 AND dosage_pct <= 100),
        actif           boolean NOT NULL DEFAULT true,
        created_at      timestamp NOT NULL DEFAULT now()
      );
      COMMENT ON COLUMN couleurs.clarte IS '1 = naturel / très clair … 9 = noir : ordre de passage sur presse (clair → foncé)';
      COMMENT ON COLUMN couleurs.dosage_pct IS 'Mélange-maître (colorant) en % de la matière à colorer';
      INSERT INTO couleurs (code, libelle, code_ral, hex, clarte) VALUES
        ('NAT',   'Naturel',        NULL,       '#EDE8D8', 1),
        ('BLANC', 'Blanc',          'RAL 9010', '#F4F4F0', 2),
        ('JAUNE', 'Jaune',          'RAL 1023', '#F7B500', 3),
        ('ORANGE','Orange',         'RAL 2004', '#E75B12', 4),
        ('ROUGE', 'Rouge',          'RAL 3020', '#C1121C', 5),
        ('VERT',  'Vert',           'RAL 6018', '#57A639', 5),
        ('BLEU',  'Bleu',           'RAL 5015', '#2271B3', 6),
        ('GRIS',  'Gris',           'RAL 7035', '#CBD0CC', 3),
        ('ANTH',  'Gris anthracite','RAL 7016', '#383E42', 8),
        ('NOIR',  'Noir',           'RAL 9005', '#0A0A0A', 9);

      -- ── Articles : rôle (vendu / acheté / fabriqué), variantes de couleur ──
      ALTER TABLE articles
        ADD COLUMN vendable   boolean,
        ADD COLUMN achetable  boolean,
        ADD COLUMN fabrique   boolean,
        ADD COLUMN modele_id  uuid REFERENCES articles(id) ON DELETE RESTRICT,
        ADD COLUMN couleur_id uuid REFERENCES couleurs(id) ON DELETE RESTRICT,
        ADD CONSTRAINT ck_article_variante CHECK (modele_id IS NULL OR modele_id <> id);
      UPDATE articles SET
        vendable  = (type::text = 'PF'),
        achetable = (type::text IN ('MP','EMBALLAGE','CONSOMMABLE')),
        fabrique  = (type::text IN ('PF','SF'));
      -- Valeurs proposées selon le type quand elles ne sont pas fournies
      CREATE OR REPLACE FUNCTION fn_article_roles() RETURNS trigger LANGUAGE plpgsql AS $f$
      BEGIN
        IF NEW.vendable  IS NULL THEN NEW.vendable  := (NEW.type::text = 'PF'); END IF;
        IF NEW.achetable IS NULL THEN NEW.achetable := (NEW.type::text IN ('MP','EMBALLAGE','CONSOMMABLE')); END IF;
        IF NEW.fabrique  IS NULL THEN NEW.fabrique  := (NEW.type::text IN ('PF','SF')); END IF;
        RETURN NEW;
      END $f$;
      CREATE TRIGGER trg_article_roles BEFORE INSERT OR UPDATE ON articles FOR EACH ROW EXECUTE FUNCTION fn_article_roles();
      ALTER TABLE articles
        ALTER COLUMN vendable SET NOT NULL, ALTER COLUMN achetable SET NOT NULL, ALTER COLUMN fabrique SET NOT NULL;
      CREATE INDEX idx_articles_modele ON articles (modele_id) WHERE modele_id IS NOT NULL;
      CREATE UNIQUE INDEX uq_article_variante ON articles (modele_id, couleur_id) WHERE modele_id IS NOT NULL AND couleur_id IS NOT NULL;

      -- ── Nomenclatures : matière à colorer ────────────────────────────────
      ALTER TABLE nomenclatures ADD COLUMN a_colorer boolean NOT NULL DEFAULT false;
      COMMENT ON COLUMN nomenclatures.a_colorer IS 'Matière à colorer : le mélange-maître de la couleur de la variante est ajouté à l''OF';

      -- Nomenclature par défaut : celle de l'article, sinon celle de son modèle (variantes)
      CREATE OR REPLACE FUNCTION fn_nomenclature_par_defaut(p_article uuid) RETURNS uuid LANGUAGE sql STABLE AS $f$
        SELECT v.id FROM versions_nomenclature v
        WHERE v.statut = 'VALIDEE'
          AND (v.date_debut IS NULL OR v.date_debut <= CURRENT_DATE)
          AND (v.date_fin IS NULL OR v.date_fin >= CURRENT_DATE)
          AND (v.article_id = p_article OR v.article_id = (SELECT modele_id FROM articles WHERE id = p_article))
        ORDER BY (v.article_id = p_article) DESC, v.sequence, v.version DESC LIMIT 1
      $f$;

      -- ── OF : responsable, OF parent (semi-finis) ─────────────────────────
      ALTER TABLE ordres_fabrication
        ADD COLUMN responsable_id uuid REFERENCES employes(id) ON DELETE SET NULL,
        ADD COLUMN of_parent_id   uuid REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
        ADD COLUMN ordre_passage  integer;
      COMMENT ON COLUMN ordres_fabrication.ordre_passage IS 'Rang de passage sur la presse (ordonnancement des couleurs)';
      CREATE INDEX idx_of_parent ON ordres_fabrication (of_parent_id) WHERE of_parent_id IS NOT NULL;

      -- ── Postes : changement de teinte (presses) ──────────────────────────
      ALTER TABLE postes_charge
        ADD COLUMN temps_changement_teinte_min numeric(8,2) NOT NULL DEFAULT 0,
        ADD COLUMN purge_kg numeric(10,3) NOT NULL DEFAULT 0;
      COMMENT ON COLUMN postes_charge.temps_changement_teinte_min IS 'Temps de changement de couleur vers une teinte plus foncée ; plus long vers une teinte plus claire';
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE postes_charge DROP COLUMN IF EXISTS purge_kg, DROP COLUMN IF EXISTS temps_changement_teinte_min;
      ALTER TABLE ordres_fabrication DROP COLUMN IF EXISTS ordre_passage, DROP COLUMN IF EXISTS of_parent_id, DROP COLUMN IF EXISTS responsable_id;
      CREATE OR REPLACE FUNCTION fn_nomenclature_par_defaut(p_article uuid) RETURNS uuid LANGUAGE sql STABLE AS $f$
        SELECT id FROM versions_nomenclature
        WHERE article_id = p_article AND statut = 'VALIDEE'
          AND (date_debut IS NULL OR date_debut <= CURRENT_DATE)
          AND (date_fin IS NULL OR date_fin >= CURRENT_DATE)
        ORDER BY sequence, version DESC LIMIT 1
      $f$;
      ALTER TABLE nomenclatures DROP COLUMN IF EXISTS a_colorer;
      DROP TRIGGER IF EXISTS trg_article_roles ON articles;
      DROP FUNCTION IF EXISTS fn_article_roles();
      ALTER TABLE articles
        DROP CONSTRAINT IF EXISTS ck_article_variante,
        DROP COLUMN IF EXISTS couleur_id, DROP COLUMN IF EXISTS modele_id,
        DROP COLUMN IF EXISTS fabrique, DROP COLUMN IF EXISTS achetable, DROP COLUMN IF EXISTS vendable;
      DROP TABLE IF EXISTS couleurs;
    `);
  }
}
