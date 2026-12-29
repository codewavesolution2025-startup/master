-- Supprime les données de démonstration plasturgie (demo_plasturgie.sql).
-- Les OF, mouvements et lots de ces articles sont supprimés ; les couleurs sont conservées.
DO $$
DECLARE v_ids uuid[] := ARRAY(SELECT id FROM articles WHERE designation_longue = '[DEMO]'
                                AND (reference LIKE 'PF-SEAU-10L%' OR reference IN ('SF-ANSE-SEAU','MP-PP-HOMO','MP-PP-BROYE','MB-ROUGE','MB-BLEU','MB-NOIR','MB-BLANC','EMB-CARTON-SEAU')));
        v_of uuid[];
BEGIN
  v_of := ARRAY(SELECT id FROM ordres_fabrication WHERE article_id = ANY(v_ids));
  UPDATE couleurs SET masterbatch_id = NULL, dosage_pct = 0 WHERE masterbatch_id = ANY(v_ids);
  DELETE FROM consommations_mp WHERE of_id = ANY(v_of);
  DELETE FROM declarations_production WHERE of_id = ANY(v_of);
  DELETE FROM of_operations WHERE of_id = ANY(v_of);
  DELETE FROM of_composants WHERE of_id = ANY(v_of);
  DELETE FROM of_sous_produits WHERE of_id = ANY(v_of);
  UPDATE ordres_fabrication SET of_parent_id = NULL, of_origine_id = NULL WHERE of_parent_id = ANY(v_of) OR of_origine_id = ANY(v_of);
  DELETE FROM ordres_fabrication WHERE id = ANY(v_of);
  DELETE FROM lignes_devis WHERE article_id = ANY(v_ids);
  IF to_regclass('tarifs_clients') IS NOT NULL THEN DELETE FROM tarifs_clients WHERE article_id = ANY(v_ids); END IF;
  DELETE FROM mouvements_stock WHERE article_id = ANY(v_ids);
  DELETE FROM lots WHERE article_id = ANY(v_ids);
  DELETE FROM nomenclature_sous_produits WHERE version_id IN (SELECT id FROM versions_nomenclature WHERE article_id = ANY(v_ids));
  DELETE FROM nomenclatures WHERE article_parent = ANY(v_ids) OR composant_id = ANY(v_ids);
  DELETE FROM versions_nomenclature WHERE article_id = ANY(v_ids);
  DELETE FROM operations_gamme WHERE gamme_id IN (SELECT id FROM gammes WHERE code IN ('G-SEAU-10L','G-ANSE-SEAU'));
  DELETE FROM gammes WHERE code IN ('G-SEAU-10L','G-ANSE-SEAU');
  IF to_regclass('habilitations') IS NOT NULL THEN
    DELETE FROM habilitations WHERE commentaire = '[DEMO]' AND machine_id IN (SELECT id FROM machines WHERE code IN ('M-PRESSE-01','M-PRESSE-02'));
  END IF;
  DELETE FROM articles WHERE id = ANY(v_ids) AND modele_id IS NOT NULL;
  DELETE FROM articles WHERE id = ANY(v_ids);
  DELETE FROM machines WHERE code IN ('M-PRESSE-01','M-PRESSE-02');
  DELETE FROM postes_charge WHERE code IN ('PRESSE-01','PRESSE-02') AND NOT EXISTS (SELECT 1 FROM operations_gamme g WHERE g.poste_charge_id = postes_charge.id);
END $$;
