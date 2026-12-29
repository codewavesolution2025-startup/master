-- Retour arrière de l'alignement MCD (supprime uniquement ce que la migration a ajouté)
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
