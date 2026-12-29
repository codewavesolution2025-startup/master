import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Alignement du schéma sur le MCD Supply Chain (additif, sans rupture).
 *
 * Ajoute : unités + conversions, familles hiérarchiques, ateliers, machines,
 * calendriers et fermetures, versions de nomenclature, opérations d'OF, motifs,
 * arrêts de production, contrôles qualité en cours / finaux, maintenance.
 * Met à jour fn_lancer_of (version figée + création des opérations d'OF).
 *
 * Lancer :  npm run typeorm -- migration:run  -d src/database/data-source.ts
 * Annuler : npm run typeorm -- migration:revert -d src/database/data-source.ts
 */
export class AlignementMcd1790450000000 implements MigrationInterface {
  name = 'AlignementMcd1790450000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`-- ═══════════════════════════════════════════════════════════════════════════
-- Alignement du schéma existant sur le MCD Supply Chain
-- Migration additive : aucune table ni colonne existante supprimée ou renommée.
-- Nouvelles colonnes toutes facultatives (ou avec valeur par défaut) :
-- le code NestJS et React existant continue de fonctionner sans modification.
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────────────────────────────────────────────────────
-- 1. RÉFÉRENTIELS — unités, familles hiérarchiques, compléments article
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE unites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       varchar(10)  NOT NULL UNIQUE,
  libelle    varchar(50)  NOT NULL,
  categorie  varchar(20)  NOT NULL DEFAULT 'QUANTITE'
             CHECK (categorie IN ('QUANTITE','MASSE','LONGUEUR','SURFACE','VOLUME','TEMPS','AUTRE')),
  actif      boolean      NOT NULL DEFAULT true,
  created_at timestamp NOT NULL DEFAULT now()
);
COMMENT ON TABLE unites IS 'Référentiel des unités de mesure (MCD : UNITE)';

CREATE TABLE conversions_unite (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unite_source_id  uuid NOT NULL REFERENCES unites(id) ON DELETE CASCADE,
  unite_cible_id   uuid NOT NULL REFERENCES unites(id) ON DELETE CASCADE,
  coefficient      numeric(18,6) NOT NULL CHECK (coefficient > 0),
  UNIQUE (unite_source_id, unite_cible_id),
  CHECK (unite_source_id <> unite_cible_id)
);
COMMENT ON TABLE conversions_unite IS '1 unité source = coefficient × unité cible (MCD : CONVERTIR)';

INSERT INTO unites (code, libelle, categorie) VALUES
  ('pce', 'Pièce', 'QUANTITE'), ('kg', 'Kilogramme', 'MASSE'), ('g', 'Gramme', 'MASSE'),
  ('t', 'Tonne', 'MASSE'), ('m', 'Mètre', 'LONGUEUR'), ('mm', 'Millimètre', 'LONGUEUR'),
  ('m2', 'Mètre carré', 'SURFACE'), ('L', 'Litre', 'VOLUME'), ('m3', 'Mètre cube', 'VOLUME'),
  ('h', 'Heure', 'TEMPS'), ('min', 'Minute', 'TEMPS'),
  ('N.m', 'Newton-mètre', 'AUTRE'), ('bar', 'Bar', 'AUTRE'), ('HRC', 'Dureté Rockwell C', 'AUTRE');

-- Toute unité déjà saisie en texte libre et absente du référentiel est ajoutée
INSERT INTO unites (code, libelle, categorie)
SELECT DISTINCT u, u, 'AUTRE' FROM (
  SELECT unite_mesure AS u FROM articles
  UNION SELECT unite FROM nomenclatures
  UNION SELECT unite FROM lignes_commande_achat
  UNION SELECT unite FROM criteres_controle
) s
WHERE u IS NOT NULL AND btrim(u) <> '' AND NOT EXISTS (SELECT 1 FROM unites x WHERE x.code = s.u);

INSERT INTO conversions_unite (unite_source_id, unite_cible_id, coefficient)
SELECT s.id, c.id, v.coef FROM (VALUES
  ('kg','g',1000), ('t','kg',1000), ('m','mm',1000), ('m3','L',1000), ('h','min',60)
) v(src, cib, coef)
JOIN unites s ON s.code = v.src JOIN unites c ON c.code = v.cib;

ALTER TABLE familles_articles
  ADD COLUMN parent_id uuid REFERENCES familles_articles(id) ON DELETE SET NULL;

ALTER TABLE articles
  ADD COLUMN unite_id   uuid REFERENCES unites(id),
  ADD COLUMN taux_tva   numeric(5,2)  NOT NULL DEFAULT 20,
  ADD COLUMN cump       numeric(14,4) NOT NULL DEFAULT 0,
  ADD COLUMN code_barre varchar(50),
  ADD COLUMN photo_url  text;
UPDATE articles a SET unite_id = u.id FROM unites u WHERE u.code = a.unite_mesure;
CREATE INDEX idx_articles_unite ON articles (unite_id);

-- ───────────────────────────────────────────────────────────────────────────
-- 2. RESSOURCES — ateliers, machines, calendriers
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE ateliers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            varchar(20)  NOT NULL UNIQUE,
  nom             varchar(100) NOT NULL,
  site_id         uuid NOT NULL REFERENCES sites(id),
  type            varchar(30),
  responsable_id  uuid REFERENCES utilisateurs(id) ON DELETE SET NULL,
  actif           boolean NOT NULL DEFAULT true,
  created_at      timestamp NOT NULL DEFAULT now(),
  updated_at      timestamp NOT NULL DEFAULT now()
);
COMMENT ON TABLE ateliers IS 'Atelier de production, regroupe des postes de charge (MCD : ATELIER)';

-- Un atelier principal par site, pour rattacher les postes existants
INSERT INTO ateliers (code, nom, site_id)
SELECT left('ATL-' || s.code, 20), 'Atelier principal ' || s.nom, s.id FROM sites s;

ALTER TABLE postes_charge
  ADD COLUMN atelier_id uuid REFERENCES ateliers(id),
  ADD COLUMN etat varchar(15) NOT NULL DEFAULT 'DISPONIBLE'
    CHECK (etat IN ('DISPONIBLE','EN_PANNE','MAINTENANCE','HORS_SERVICE'));
UPDATE postes_charge p SET atelier_id = a.id
FROM ateliers a WHERE a.site_id = p.site_id AND a.code = left('ATL-' || (SELECT code FROM sites WHERE id = p.site_id), 20);
CREATE INDEX idx_postes_charge_atelier ON postes_charge (atelier_id);

CREATE TABLE types_machine (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code    varchar(20) NOT NULL UNIQUE,
  libelle varchar(80) NOT NULL
);

CREATE TABLE machines (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code               varchar(20)  NOT NULL UNIQUE,
  nom                varchar(100) NOT NULL,
  type_machine_id    uuid NOT NULL REFERENCES types_machine(id),
  poste_charge_id    uuid REFERENCES postes_charge(id) ON DELETE SET NULL,
  marque             varchar(50),
  modele             varchar(50),
  num_serie          varchar(50),
  date_mise_service  date,
  cout_horaire       numeric(10,4) NOT NULL DEFAULT 0,
  etat               varchar(15) NOT NULL DEFAULT 'DISPONIBLE'
                     CHECK (etat IN ('DISPONIBLE','EN_PANNE','MAINTENANCE','HORS_SERVICE')),
  actif              boolean NOT NULL DEFAULT true,
  created_at         timestamp NOT NULL DEFAULT now(),
  updated_at         timestamp NOT NULL DEFAULT now()
);
CREATE INDEX idx_machines_poste ON machines (poste_charge_id);
COMMENT ON TABLE machines IS 'Machine installée sur un poste de charge (MCD : MACHINE)';

CREATE TABLE calendriers_poste (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poste_charge_id  uuid NOT NULL REFERENCES postes_charge(id) ON DELETE CASCADE,
  jour_semaine     smallint NOT NULL CHECK (jour_semaine BETWEEN 1 AND 7),
  heure_debut      time NOT NULL,
  heure_fin        time NOT NULL,
  actif            boolean NOT NULL DEFAULT true,
  CHECK (heure_fin > heure_debut)
);
CREATE INDEX idx_calendriers_poste ON calendriers_poste (poste_charge_id);

CREATE TABLE fermetures (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  site_id          uuid REFERENCES sites(id) ON DELETE CASCADE,
  poste_charge_id  uuid REFERENCES postes_charge(id) ON DELETE CASCADE,
  date_debut       timestamp NOT NULL,
  date_fin         timestamp NOT NULL,
  motif            varchar(100),
  CHECK (date_fin > date_debut),
  CHECK (site_id IS NOT NULL OR poste_charge_id IS NOT NULL)
);
COMMENT ON TABLE fermetures IS 'Jours fériés, congés, arrêts planifiés d''un site ou d''un poste (MCD : CALENDRIER_EXCEPTION)';

ALTER TABLE operations_gamme
  ADD COLUMN machine_id     uuid REFERENCES machines(id) ON DELETE SET NULL,
  ADD COLUMN sous_traitee   boolean NOT NULL DEFAULT false,
  ADD COLUMN fournisseur_id uuid REFERENCES fournisseurs(id);

-- ───────────────────────────────────────────────────────────────────────────
-- 3. DONNÉES TECHNIQUES — versions de nomenclature
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE versions_nomenclature (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id     uuid NOT NULL REFERENCES articles(id),
  version        integer NOT NULL DEFAULT 1,
  quantite_base  numeric(14,6) NOT NULL DEFAULT 1 CHECK (quantite_base > 0),
  statut         varchar(10) NOT NULL DEFAULT 'BROUILLON'
                 CHECK (statut IN ('BROUILLON','VALIDEE','OBSOLETE')),
  date_debut     date,
  date_fin       date,
  commentaire    text,
  created_by     uuid,
  created_at     timestamp NOT NULL DEFAULT now(),
  UNIQUE (article_id, version),
  CHECK (date_fin IS NULL OR date_debut IS NULL OR date_fin >= date_debut)
);
COMMENT ON TABLE versions_nomenclature IS 'En-tête versionné de nomenclature (MCD : NOMENCLATURE) ; les lignes restent dans nomenclatures';
-- Une seule version VALIDEE par article
CREATE UNIQUE INDEX uq_version_nomenclature_validee ON versions_nomenclature (article_id) WHERE statut = 'VALIDEE';

INSERT INTO versions_nomenclature (article_id, version, statut, date_debut, commentaire)
SELECT article_parent, 1, 'VALIDEE', min(date_debut), 'Version initiale créée par la migration'
FROM nomenclatures GROUP BY article_parent;

ALTER TABLE nomenclatures
  ADD COLUMN version_id uuid REFERENCES versions_nomenclature(id) ON DELETE CASCADE;
UPDATE nomenclatures n SET version_id = v.id
FROM versions_nomenclature v WHERE v.article_id = n.article_parent AND v.version = 1;
CREATE INDEX idx_nomenclatures_version ON nomenclatures (version_id);

-- ───────────────────────────────────────────────────────────────────────────
-- 4. PRODUCTION — OF versionnés, suivi par opération, motifs, arrêts
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE motifs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       varchar(30) NOT NULL UNIQUE,
  libelle    varchar(100) NOT NULL,
  categorie  varchar(10) NOT NULL CHECK (categorie IN ('ARRET','REBUT')),
  actif      boolean NOT NULL DEFAULT true
);
INSERT INTO motifs (code, libelle, categorie) VALUES
  ('PANNE', 'Panne machine', 'ARRET'), ('REGLAGE', 'Réglage / changement de série', 'ARRET'),
  ('MANQUE_MP', 'Manque matière', 'ARRET'), ('MANQUE_OP', 'Manque opérateur', 'ARRET'),
  ('MAINT_PREV', 'Maintenance préventive', 'ARRET'),
  ('DIM', 'Hors tolérance dimensionnelle', 'REBUT'), ('ASPECT', 'Défaut d''aspect', 'REBUT'),
  ('MATIERE', 'Défaut matière', 'REBUT');
INSERT INTO motifs (code, libelle, categorie)
SELECT DISTINCT code_motif_rebut, code_motif_rebut, 'REBUT' FROM declarations_production
WHERE code_motif_rebut IS NOT NULL AND btrim(code_motif_rebut) <> ''
  AND NOT EXISTS (SELECT 1 FROM motifs m WHERE m.code = code_motif_rebut);

ALTER TABLE ordres_fabrication
  ADD COLUMN nomenclature_version_id  uuid REFERENCES versions_nomenclature(id),
  ADD COLUMN ligne_commande_client_id uuid REFERENCES lignes_commande_client(id) ON DELETE SET NULL,
  ADD COLUMN priorite smallint NOT NULL DEFAULT 3 CHECK (priorite BETWEEN 1 AND 5);
-- Les OF existants pointent sur la version initiale de leur article
UPDATE ordres_fabrication o SET nomenclature_version_id = v.id
FROM versions_nomenclature v WHERE v.article_id = o.article_id AND v.version = 1;

CREATE TABLE of_operations (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  of_id               uuid NOT NULL REFERENCES ordres_fabrication(id) ON DELETE CASCADE,
  operation_gamme_id  uuid REFERENCES operations_gamme(id) ON DELETE SET NULL,
  numero_op           integer NOT NULL,
  libelle             varchar(150) NOT NULL,
  poste_charge_id     uuid NOT NULL REFERENCES postes_charge(id),
  machine_id          uuid REFERENCES machines(id) ON DELETE SET NULL,
  temps_prevu_min     numeric(10,2) NOT NULL DEFAULT 0,
  temps_reel_min      numeric(10,2) NOT NULL DEFAULT 0,
  qte_bonne           numeric(12,3) NOT NULL DEFAULT 0,
  qte_rebut           numeric(12,3) NOT NULL DEFAULT 0,
  date_debut_prevue   timestamp,
  date_fin_prevue     timestamp,
  date_debut_reelle   timestamp,
  date_fin_reelle     timestamp,
  statut              varchar(15) NOT NULL DEFAULT 'A_FAIRE'
                      CHECK (statut IN ('A_FAIRE','EN_COURS','SUSPENDUE','TERMINEE')),
  UNIQUE (of_id, numero_op)
);
CREATE INDEX idx_of_operations_poste ON of_operations (poste_charge_id, statut);
COMMENT ON TABLE of_operations IS 'Opérations de l''OF copiées depuis la gamme au lancement (MCD : OF_OPERATION)';

ALTER TABLE declarations_production
  ADD COLUMN of_operation_id uuid REFERENCES of_operations(id) ON DELETE SET NULL,
  ADD COLUMN motif_rebut_id  uuid REFERENCES motifs(id),
  ADD COLUMN lot_produit_id  uuid REFERENCES lots(id);
UPDATE declarations_production d SET motif_rebut_id = m.id FROM motifs m WHERE m.code = d.code_motif_rebut;

CREATE TABLE arrets_production (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poste_charge_id  uuid NOT NULL REFERENCES postes_charge(id),
  machine_id       uuid REFERENCES machines(id) ON DELETE SET NULL,
  of_id            uuid REFERENCES ordres_fabrication(id) ON DELETE SET NULL,
  motif_id         uuid NOT NULL REFERENCES motifs(id),
  date_debut       timestamp NOT NULL,
  date_fin         timestamp,
  duree_min        numeric(10,2) GENERATED ALWAYS AS (
                     CASE WHEN date_fin IS NULL THEN NULL
                          ELSE round((EXTRACT(EPOCH FROM (date_fin - date_debut)) / 60)::numeric, 2) END
                   ) STORED,
  commentaire      text,
  created_by       uuid,
  created_at       timestamp NOT NULL DEFAULT now(),
  CHECK (date_fin IS NULL OR date_fin >= date_debut)
);
CREATE INDEX idx_arrets_poste_date ON arrets_production (poste_charge_id, date_debut);
COMMENT ON TABLE arrets_production IS 'Arrêts de poste ou de machine, base du calcul du TRS (MCD : ARRET_PRODUCTION)';

-- ───────────────────────────────────────────────────────────────────────────
-- 5. QUALITÉ — contrôles en cours de fabrication et finaux
-- ───────────────────────────────────────────────────────────────────────────
ALTER TABLE plans_controle
  ADD COLUMN type_controle varchar(15) NOT NULL DEFAULT 'RECEPTION'
    CHECK (type_controle IN ('RECEPTION','EN_COURS','FINAL')),
  ADD COLUMN operation_gamme_id uuid REFERENCES operations_gamme(id) ON DELETE SET NULL;

ALTER TABLE controles_reception
  ALTER COLUMN reception_id DROP NOT NULL,
  ALTER COLUMN lot_id DROP NOT NULL,
  ADD COLUMN type_controle varchar(15) NOT NULL DEFAULT 'RECEPTION'
    CHECK (type_controle IN ('RECEPTION','EN_COURS','FINAL')),
  ADD COLUMN of_id uuid REFERENCES ordres_fabrication(id),
  ADD COLUMN of_operation_id uuid REFERENCES of_operations(id) ON DELETE SET NULL,
  ADD CONSTRAINT ck_controle_origine CHECK (
    (type_controle = 'RECEPTION' AND reception_id IS NOT NULL)
    OR (type_controle <> 'RECEPTION' AND of_id IS NOT NULL)
  );
COMMENT ON TABLE controles_reception IS 'Contrôles qualité : réception, en cours de fabrication ou final (MCD : CONTROLE_QUALITE)';

-- ───────────────────────────────────────────────────────────────────────────
-- 6. MAINTENANCE
-- ───────────────────────────────────────────────────────────────────────────
CREATE TABLE plans_maintenance (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id          uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
  libelle             varchar(150) NOT NULL,
  frequence_jours     integer NOT NULL CHECK (frequence_jours > 0),
  derniere_execution  date,
  prochaine_echeance  date,
  actif               boolean NOT NULL DEFAULT true
);
CREATE INDEX idx_plans_maintenance_echeance ON plans_maintenance (prochaine_echeance) WHERE actif;

CREATE TABLE interventions_maintenance (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference       varchar(30) NOT NULL UNIQUE,
  machine_id      uuid NOT NULL REFERENCES machines(id),
  plan_id         uuid REFERENCES plans_maintenance(id) ON DELETE SET NULL,
  arret_id        uuid REFERENCES arrets_production(id) ON DELETE SET NULL,
  type            varchar(10) NOT NULL CHECK (type IN ('PREVENTIVE','CURATIVE')),
  date_planifiee  timestamp,
  date_debut      timestamp,
  date_fin        timestamp,
  technicien_id   uuid REFERENCES utilisateurs(id) ON DELETE SET NULL,
  description     text,
  cout            numeric(12,2) NOT NULL DEFAULT 0,
  statut          varchar(10) NOT NULL DEFAULT 'PLANIFIEE'
                  CHECK (statut IN ('PLANIFIEE','EN_COURS','TERMINEE','ANNULEE')),
  created_by      uuid,
  created_at      timestamp NOT NULL DEFAULT now()
);
CREATE INDEX idx_interventions_machine ON interventions_maintenance (machine_id, statut);

-- ───────────────────────────────────────────────────────────────────────────
-- 7. fn_lancer_of : version de nomenclature + création des opérations d'OF
--    Comportement existant conservé (contrôle stock, réservations FIFO).
-- ───────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.fn_lancer_of(p_of_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_of          ordres_fabrication%ROWTYPE;
  v_composant   RECORD;
  v_stock_dispo DECIMAL;
  v_manquants   JSONB := '[]'::JSONB;
  v_lot_choisi  UUID;
  v_qte_base    DECIMAL := 1;
BEGIN
  -- 1. Charger et verrouiller l'OF
  SELECT * INTO v_of FROM ordres_fabrication WHERE id = p_of_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('succes', false, 'erreur', 'OF introuvable');
  END IF;

  IF v_of.statut IS DISTINCT FROM 'VALIDE' THEN
    RETURN jsonb_build_object(
      'succes', false,
      'erreur', 'Statut OF invalide : ' || v_of.statut
    );
  END IF;

  -- 1 bis. Figer la version de nomenclature (VALIDEE) si elle n'est pas renseignée
  IF v_of.nomenclature_version_id IS NULL THEN
    SELECT id INTO v_of.nomenclature_version_id
    FROM versions_nomenclature
    WHERE article_id = v_of.article_id AND statut = 'VALIDEE';
  END IF;
  IF v_of.nomenclature_version_id IS NOT NULL THEN
    SELECT quantite_base INTO v_qte_base FROM versions_nomenclature WHERE id = v_of.nomenclature_version_id;
  END IF;

  -- 2. Vérifier disponibilité de toutes les MP (RG04)
  FOR v_composant IN
    SELECT
      n.composant_id,
      a.designation,
      ROUND(n.qte_avec_perte * v_of.quantite_prevue / v_qte_base, 3) AS qte_besoin
    FROM nomenclatures n
    JOIN articles a ON a.id = n.composant_id
    WHERE n.article_parent = v_of.article_id
      AND n.actif = true
      AND (n.date_fin IS NULL OR n.date_fin >= CURRENT_DATE)
      AND (v_of.nomenclature_version_id IS NULL OR n.version_id = v_of.nomenclature_version_id)
  LOOP
    SELECT COALESCE(stock_disponible, 0)
    INTO v_stock_dispo
    FROM mv_stock_actuel
    WHERE article_id = v_composant.composant_id
      AND site_id    = v_of.site_id;

    IF COALESCE(v_stock_dispo, 0) < v_composant.qte_besoin THEN
      v_manquants := v_manquants || jsonb_build_object(
        'article', v_composant.designation,
        'besoin',  v_composant.qte_besoin,
        'dispo',   COALESCE(v_stock_dispo, 0)
      );
    END IF;
  END LOOP;

  IF jsonb_array_length(v_manquants) > 0 THEN
    RETURN jsonb_build_object(
      'succes', false,
      'erreur', 'Stock MP insuffisant',
      'manquants', v_manquants
    );
  END IF;

  -- 3. Créer les mouvements de RÉSERVATION (FIFO)
  FOR v_composant IN
    SELECT
      n.composant_id,
      ROUND(n.qte_avec_perte * v_of.quantite_prevue / v_qte_base, 3) AS qte_besoin
    FROM nomenclatures n
    WHERE n.article_parent = v_of.article_id
      AND n.actif = true
      AND (n.date_fin IS NULL OR n.date_fin >= CURRENT_DATE)
      AND (v_of.nomenclature_version_id IS NULL OR n.version_id = v_of.nomenclature_version_id)
  LOOP
    SELECT l.id INTO v_lot_choisi
    FROM lots l
    WHERE l.article_id = v_composant.composant_id
      AND l.statut     = 'DISPONIBLE'
    ORDER BY l.date_reception ASC
    LIMIT 1;

    INSERT INTO mouvements_stock(
      article_id, lot_id, site_id, type_mouvement,
      quantite, sens, origine_type, origine_id, created_by
    ) VALUES (
      v_composant.composant_id, v_lot_choisi, v_of.site_id,
      'RESERVATION', v_composant.qte_besoin, -1,
      'OF', p_of_id, p_user_id
    );
  END LOOP;

  -- 3 bis. Copier les opérations de la gamme dans of_operations (suivi par opération)
  IF v_of.gamme_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM of_operations WHERE of_id = p_of_id) THEN
    INSERT INTO of_operations (
      of_id, operation_gamme_id, numero_op, libelle, poste_charge_id, machine_id, temps_prevu_min
    )
    SELECT p_of_id, og.id, og.numero_op, og.libelle, og.poste_charge_id, og.machine_id,
           og.temps_preparation + og.temps_unitaire * v_of.quantite_prevue + og.temps_nettoyage
    FROM operations_gamme og
    WHERE og.gamme_id = v_of.gamme_id;
  END IF;

  -- 4. Mettre à jour le statut de l'OF
  UPDATE ordres_fabrication
  SET
    statut                  = 'LANCE',
    quantite_lancee         = quantite_prevue,
    nomenclature_version_id = v_of.nomenclature_version_id,
    date_debut_reelle       = NOW(),
    updated_at              = NOW()
  WHERE id = p_of_id;

  RETURN jsonb_build_object('succes', true, 'message', 'OF lancé avec succès');
END;
$function$;
`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`-- Retour arrière de l'alignement MCD (supprime uniquement ce que la migration a ajouté)
DROP TABLE IF EXISTS interventions_maintenance;
DROP TABLE IF EXISTS plans_maintenance;
ALTER TABLE controles_reception
  DROP CONSTRAINT IF EXISTS ck_controle_origine,
  DROP COLUMN IF EXISTS of_operation_id,
  DROP COLUMN IF EXISTS of_id,
  DROP COLUMN IF EXISTS type_controle;
-- reception_id / lot_id restent facultatifs : les contrôles de production éventuels empêcheraient le retour à NOT NULL
ALTER TABLE plans_controle DROP COLUMN IF EXISTS operation_gamme_id, DROP COLUMN IF EXISTS type_controle;
DROP TABLE IF EXISTS arrets_production;
ALTER TABLE declarations_production
  DROP COLUMN IF EXISTS lot_produit_id, DROP COLUMN IF EXISTS motif_rebut_id, DROP COLUMN IF EXISTS of_operation_id;
DROP TABLE IF EXISTS of_operations;
ALTER TABLE ordres_fabrication
  DROP COLUMN IF EXISTS priorite, DROP COLUMN IF EXISTS ligne_commande_client_id, DROP COLUMN IF EXISTS nomenclature_version_id;
DROP TABLE IF EXISTS motifs;
ALTER TABLE nomenclatures DROP COLUMN IF EXISTS version_id;
DROP TABLE IF EXISTS versions_nomenclature;
ALTER TABLE operations_gamme
  DROP COLUMN IF EXISTS fournisseur_id, DROP COLUMN IF EXISTS sous_traitee, DROP COLUMN IF EXISTS machine_id;
DROP TABLE IF EXISTS fermetures;
DROP TABLE IF EXISTS calendriers_poste;
DROP TABLE IF EXISTS machines;
DROP TABLE IF EXISTS types_machine;
ALTER TABLE postes_charge DROP COLUMN IF EXISTS etat, DROP COLUMN IF EXISTS atelier_id;
DROP TABLE IF EXISTS ateliers;
ALTER TABLE articles
  DROP COLUMN IF EXISTS photo_url, DROP COLUMN IF EXISTS code_barre, DROP COLUMN IF EXISTS cump,
  DROP COLUMN IF EXISTS taux_tva, DROP COLUMN IF EXISTS unite_id;
ALTER TABLE familles_articles DROP COLUMN IF EXISTS parent_id;
DROP TABLE IF EXISTS conversions_unite;
DROP TABLE IF EXISTS unites;
-- Restauration de fn_lancer_of d'origine
CREATE OR REPLACE FUNCTION public.fn_lancer_of(p_of_id uuid, p_user_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_of          ordres_fabrication%ROWTYPE;
  v_composant   RECORD;
  v_stock_dispo DECIMAL;
  v_manquants   JSONB := '[]'::JSONB;
  v_lot_choisi  UUID;
BEGIN
  -- 1. Charger et verrouiller l'OF
  SELECT * INTO v_of FROM ordres_fabrication WHERE id = p_of_id FOR UPDATE;

  IF v_of.statut != 'VALIDE' THEN
    RETURN jsonb_build_object(
      'succes', false,
      'erreur', 'Statut OF invalide : ' || v_of.statut
    );
  END IF;

  -- 2. Vérifier disponibilité de toutes les MP (RG04)
  FOR v_composant IN
    SELECT
      n.composant_id,
      a.designation,
      ROUND(n.qte_avec_perte * v_of.quantite_prevue, 3) AS qte_besoin
    FROM nomenclatures n
    JOIN articles a ON a.id = n.composant_id
    WHERE n.article_parent = v_of.article_id
      AND n.actif = true
      AND (n.date_fin IS NULL OR n.date_fin >= CURRENT_DATE)
  LOOP
    SELECT COALESCE(stock_disponible, 0)
    INTO v_stock_dispo
    FROM mv_stock_actuel
    WHERE article_id = v_composant.composant_id
      AND site_id    = v_of.site_id;

    IF COALESCE(v_stock_dispo, 0) < v_composant.qte_besoin THEN
      v_manquants := v_manquants || jsonb_build_object(
        'article', v_composant.designation,
        'besoin',  v_composant.qte_besoin,
        'dispo',   COALESCE(v_stock_dispo, 0)
      );
    END IF;
  END LOOP;

  IF jsonb_array_length(v_manquants) > 0 THEN
    RETURN jsonb_build_object(
      'succes', false,
      'erreur', 'Stock MP insuffisant',
      'manquants', v_manquants
    );
  END IF;

  -- 3. Créer les mouvements de RÉSERVATION (FIFO)
  FOR v_composant IN
    SELECT
      n.composant_id,
      ROUND(n.qte_avec_perte * v_of.quantite_prevue, 3) AS qte_besoin
    FROM nomenclatures n
    WHERE n.article_parent = v_of.article_id
      AND n.actif = true
      AND (n.date_fin IS NULL OR n.date_fin >= CURRENT_DATE)
  LOOP
    SELECT l.id INTO v_lot_choisi
    FROM lots l
    WHERE l.article_id = v_composant.composant_id
      AND l.statut     = 'DISPONIBLE'
    ORDER BY l.date_reception ASC
    LIMIT 1;

    INSERT INTO mouvements_stock(
      article_id, lot_id, site_id, type_mouvement,
      quantite, sens, origine_type, origine_id, created_by
    ) VALUES (
      v_composant.composant_id, v_lot_choisi, v_of.site_id,
      'RESERVATION', v_composant.qte_besoin, -1,
      'OF', p_of_id, p_user_id
    );
  END LOOP;

  -- 4. Mettre à jour le statut de l'OF
  UPDATE ordres_fabrication
  SET
    statut            = 'LANCE',
    quantite_lancee   = quantite_prevue,
    date_debut_reelle = NOW(),
    updated_at        = NOW()
  WHERE id = p_of_id;

  RETURN jsonb_build_object('succes', true, 'message', 'OF lancé avec succès');
END;
$function$

;
`);
  }
}
