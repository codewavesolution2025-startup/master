-- ═══════════════════════════════════════════════════════════════════════════
-- Données de DÉMONSTRATION — plasturgie (injection), produits de plusieurs couleurs
--  - matière PP, mélanges-maîtres (colorants) rouge / bleu / noir / blanc
--  - semi-fini : anse de seau injectée ; produit fini : seau 10 L (modèle)
--    décliné en 4 couleurs (variantes), une seule nomenclature pour toutes
--  - presses à injecter avec temps de changement de couleur et purge
--  - 4 OF brouillons dans un ordre de couleurs défavorable (à optimiser)
-- Articles marqués « [DEMO] » (désignation longue) → demo_plasturgie_nettoyage.sql
-- À lancer après la migration 1790800000000-ProduitsCouleursPersonnelOf. Relançable.
-- ═══════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  -- Site principal : celui qui a le plus de postes de charge
  v_site uuid := (SELECT s.id FROM sites s ORDER BY (SELECT count(*) FROM postes_charge p WHERE p.site_id = s.id) DESC, s.code LIMIT 1);
  v_atelier uuid;
  v_type uuid;
  v_user uuid := (SELECT id FROM utilisateurs WHERE role = 'ADMIN' ORDER BY created_at LIMIT 1);
  v_pp uuid; v_broye uuid; v_carton uuid; v_anse uuid; v_seau uuid;
  v_p1 uuid; v_p2 uuid; v_mont uuid; v_m1 uuid; v_m2 uuid;
  v_g_seau uuid; v_g_anse uuid; v_op10 uuid; v_op20 uuid; v_op_anse uuid;
  v_bom uuid;
  r record;
  v_jour date := CURRENT_DATE + 1;
BEGIN
  SELECT id INTO v_atelier FROM ateliers WHERE site_id = v_site ORDER BY code LIMIT 1;

  -- ── Articles ──────────────────────────────────────────────────────────
  INSERT INTO articles (reference, designation, designation_longue, type, unite_mesure, stock_mini, prix_achat_std, cump, gestion_par_lot)
  VALUES
    ('MP-PP-HOMO',  'Polypropylène homopolymère granulés', '[DEMO]', 'MP', 'kg', 500, 1.35, 1.35, false),
    ('MP-PP-BROYE', 'Rebroyé PP (carottes et rebuts)',     '[DEMO]', 'MP', 'kg', 0,   0.40, 0.40, false),
    ('MB-ROUGE',    'Mélange-maître rouge',                '[DEMO]', 'MP', 'kg', 20,  6.80, 6.80, false),
    ('MB-BLEU',     'Mélange-maître bleu',                 '[DEMO]', 'MP', 'kg', 20,  7.10, 7.10, false),
    ('MB-NOIR',     'Mélange-maître noir',                 '[DEMO]', 'MP', 'kg', 20,  4.20, 4.20, false),
    ('MB-BLANC',    'Mélange-maître blanc',                '[DEMO]', 'MP', 'kg', 20,  5.50, 5.50, false),
    ('EMB-CARTON-SEAU', 'Carton de 10 seaux',              '[DEMO]', 'EMBALLAGE', 'u', 50, 0.85, 0.85, false)
  ON CONFLICT (reference) DO NOTHING;
  INSERT INTO articles (reference, designation, designation_longue, type, unite_mesure, stock_mini, prix_vente, poids_unitaire_kg)
  VALUES
    ('SF-ANSE-SEAU', 'Anse de seau injectée', '[DEMO]', 'SF', 'u', 0, 0, 0.03),
    ('PF-SEAU-10L',  'Seau 10 L polypropylène', '[DEMO]', 'PF', 'u', 0, 3.90, 0.62)
  ON CONFLICT (reference) DO NOTHING;
  SELECT id INTO v_pp FROM articles WHERE reference = 'MP-PP-HOMO';
  SELECT id INTO v_broye FROM articles WHERE reference = 'MP-PP-BROYE';
  SELECT id INTO v_carton FROM articles WHERE reference = 'EMB-CARTON-SEAU';
  SELECT id INTO v_anse FROM articles WHERE reference = 'SF-ANSE-SEAU';
  SELECT id INTO v_seau FROM articles WHERE reference = 'PF-SEAU-10L';

  -- ── Couleurs : mélange-maître et dosage ───────────────────────────────
  UPDATE couleurs c SET masterbatch_id = a.id, dosage_pct = v.dosage
  FROM (VALUES ('ROUGE','MB-ROUGE',2.0), ('BLEU','MB-BLEU',2.0), ('NOIR','MB-NOIR',1.0), ('BLANC','MB-BLANC',3.0)) v(code, mb, dosage)
  JOIN articles a ON a.reference = v.mb
  WHERE c.code = v.code AND c.masterbatch_id IS NULL;

  -- ── Variantes du seau (une par couleur) ───────────────────────────────
  INSERT INTO articles (reference, designation, designation_longue, type, unite_mesure, stock_mini, prix_vente, poids_unitaire_kg, modele_id, couleur_id)
  SELECT 'PF-SEAU-10L-' || c.code, 'Seau 10 L polypropylène ' || c.libelle, '[DEMO]', 'PF', 'u', 0, 3.90, 0.62, v_seau, c.id
  FROM couleurs c WHERE c.code IN ('ROUGE','BLEU','NOIR','BLANC')
  ON CONFLICT (reference) DO NOTHING;

  -- ── Presses à injecter ────────────────────────────────────────────────
  INSERT INTO postes_charge (code, libelle, type, site_id, capacite_h_jour, cout_horaire, taux_rendement, atelier_id, temps_changement_teinte_min, purge_kg)
  VALUES ('PRESSE-01', 'Presse à injecter 350 t', 'MACHINE', v_site, 16, 55, 85, v_atelier, 20, 3),
         ('PRESSE-02', 'Presse à injecter 150 t', 'MACHINE', v_site, 16, 40, 85, v_atelier, 15, 1.5)
  ON CONFLICT (code) DO NOTHING;
  SELECT id INTO v_p1 FROM postes_charge WHERE code = 'PRESSE-01';
  SELECT id INTO v_p2 FROM postes_charge WHERE code = 'PRESSE-02';
  SELECT id INTO v_mont FROM postes_charge WHERE site_id = v_site AND code LIKE 'MONT%' ORDER BY code LIMIT 1;
  IF v_mont IS NULL THEN v_mont := v_p1; END IF;

  INSERT INTO types_machine (code, libelle) VALUES ('INJECTION', 'Presse à injecter') ON CONFLICT (code) DO NOTHING;
  SELECT id INTO v_type FROM types_machine WHERE code = 'INJECTION';
  INSERT INTO machines (code, nom, type_machine_id, poste_charge_id, marque, modele, cout_horaire, etat)
  VALUES ('M-PRESSE-01', 'Presse Engel 350 t', v_type, v_p1, 'Engel', 'victory 350', 55, 'DISPONIBLE'),
         ('M-PRESSE-02', 'Presse Arburg 150 t', v_type, v_p2, 'Arburg', 'Allrounder 470', 40, 'DISPONIBLE')
  ON CONFLICT (code) DO NOTHING;
  SELECT id INTO v_m1 FROM machines WHERE code = 'M-PRESSE-01';
  SELECT id INTO v_m2 FROM machines WHERE code = 'M-PRESSE-02';

  -- ── Gammes ────────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM gammes WHERE code = 'G-SEAU-10L') THEN
    INSERT INTO gammes (article_id, code, version, statut) VALUES (v_seau, 'G-SEAU-10L', 1, 'VALIDEE') RETURNING id INTO v_g_seau;
    INSERT INTO operations_gamme (gamme_id, numero_op, libelle, poste_charge_id, machine_id, temps_preparation, temps_unitaire, temps_nettoyage, instructions)
    VALUES (v_g_seau, 10, 'Injection du seau', v_p1, v_m1, 30, 0.5, 10, 'Moule M-SEAU-10L 1 empreinte — cycle 30 s. Vérifier la teinte sur les 5 premières pièces.')
    RETURNING id INTO v_op10;
    INSERT INTO operations_gamme (gamme_id, numero_op, libelle, poste_charge_id, temps_preparation, temps_unitaire, temps_nettoyage, instructions)
    VALUES (v_g_seau, 20, 'Pose de l''anse et mise en carton', v_mont, 10, 0.2, 5, 'Clipser l''anse, 10 seaux par carton.')
    RETURNING id INTO v_op20;
  ELSE
    SELECT id INTO v_g_seau FROM gammes WHERE code = 'G-SEAU-10L';
    SELECT id INTO v_op10 FROM operations_gamme WHERE gamme_id = v_g_seau AND numero_op = 10;
    SELECT id INTO v_op20 FROM operations_gamme WHERE gamme_id = v_g_seau AND numero_op = 20;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM gammes WHERE code = 'G-ANSE-SEAU') THEN
    INSERT INTO gammes (article_id, code, version, statut) VALUES (v_anse, 'G-ANSE-SEAU', 1, 'VALIDEE') RETURNING id INTO v_g_anse;
    INSERT INTO operations_gamme (gamme_id, numero_op, libelle, poste_charge_id, machine_id, temps_preparation, temps_unitaire, temps_nettoyage)
    VALUES (v_g_anse, 10, 'Injection de l''anse (moule 4 empreintes)', v_p2, v_m2, 20, 0.1, 5) RETURNING id INTO v_op_anse;
  ELSE
    SELECT id INTO v_g_anse FROM gammes WHERE code = 'G-ANSE-SEAU';
    SELECT id INTO v_op_anse FROM operations_gamme WHERE gamme_id = v_g_anse AND numero_op = 10;
  END IF;

  -- ── Nomenclatures : une pour le modèle (toutes les couleurs), une pour l'anse ──
  IF NOT EXISTS (SELECT 1 FROM versions_nomenclature WHERE article_id = v_seau) THEN
    INSERT INTO versions_nomenclature (article_id, version, quantite_base, statut, libelle, type, sequence, gamme_id, consommation, delai_jours, commentaire)
    VALUES (v_seau, 1, 1, 'VALIDEE', 'Seau 10 L — injection + anse', 'FABRICATION', 10, v_g_seau, 'FLEXIBLE', 1, '[DEMO]')
    RETURNING id INTO v_bom;
    INSERT INTO nomenclatures (article_parent, composant_id, quantite, unite, taux_perte_pct, operation_id, version_id, sequence, actif, a_colorer) VALUES
      (v_seau, v_pp,     0.62, 'kg', 2, v_op10, v_bom, 10, true, true),
      (v_seau, v_anse,   1,    'u',  0, v_op20, v_bom, 20, true, false),
      (v_seau, v_carton, 0.1,  'u',  0, v_op20, v_bom, 30, true, false);
    INSERT INTO nomenclature_sous_produits (version_id, article_id, quantite, operation_id, part_cout_pct)
    VALUES (v_bom, v_broye, 0.012, v_op10, 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM versions_nomenclature WHERE article_id = v_anse) THEN
    INSERT INTO versions_nomenclature (article_id, version, quantite_base, statut, libelle, type, sequence, gamme_id, consommation, delai_jours, commentaire)
    VALUES (v_anse, 1, 1, 'VALIDEE', 'Anse injectée noire', 'FABRICATION', 10, v_g_anse, 'FLEXIBLE', 1, '[DEMO]')
    RETURNING id INTO v_bom;
    INSERT INTO nomenclatures (article_parent, composant_id, quantite, unite, taux_perte_pct, operation_id, version_id, sequence, actif)
    VALUES (v_anse, v_pp, 0.03, 'kg', 2, v_op_anse, v_bom, 10, true);
  END IF;

  -- ── Stock initial ─────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM mouvements_stock WHERE commentaire = '[DEMO] stock initial plasturgie') THEN
    INSERT INTO mouvements_stock (article_id, site_id, type_mouvement, quantite, sens, prix_unitaire, origine_type, created_by, commentaire)
    SELECT a.id, v_site, 'ENTREE_AJUSTEMENT', v.q, 1, a.prix_achat_std, 'INVENTAIRE', v_user, '[DEMO] stock initial plasturgie'
    FROM (VALUES ('MP-PP-HOMO', 2000), ('MB-ROUGE', 40), ('MB-BLEU', 40), ('MB-NOIR', 40), ('MB-BLANC', 40),
                 ('EMB-CARTON-SEAU', 200), ('SF-ANSE-SEAU', 150)) v(ref, q)
    JOIN articles a ON a.reference = v.ref;
  END IF;

  -- ── Habilitations sur les presses (si le module RH est installé) ──────
  IF to_regclass('habilitations') IS NOT NULL THEN
    INSERT INTO habilitations (employe_id, machine_id, niveau, date_obtention, commentaire)
    SELECT e.id, m.id, v.niveau, CURRENT_DATE - 200, '[DEMO]'
    FROM (VALUES ('EMP-001','M-PRESSE-01','EXPERT'), ('EMP-008','M-PRESSE-01','APPRENTI'),
                 ('EMP-008','M-PRESSE-02','AUTONOME'), ('EMP-004','M-PRESSE-01','AUTONOME')) v(mat, mach, niveau)
    JOIN employes e ON e.matricule = v.mat JOIN machines m ON m.code = v.mach
    ON CONFLICT DO NOTHING;
  END IF;

  -- ── OF brouillons : ordre de couleurs défavorable (noir → blanc → bleu → rouge) ──
  IF NOT EXISTS (SELECT 1 FROM ordres_fabrication o JOIN articles a ON a.id = o.article_id WHERE a.modele_id = v_seau) THEN
    FOR r IN SELECT * FROM (VALUES ('NOIR', 400, 0), ('BLANC', 300, 1), ('BLEU', 500, 2), ('ROUGE', 250, 3)) t(code, q, rang) LOOP
      INSERT INTO ordres_fabrication (reference, article_id, site_id, quantite_prevue, nomenclature_version_id, gamme_id, consommation,
                                      priorite, statut, created_by, date_debut_prevue, date_fin_prevue)
      SELECT fn_prochain_numero('OF'), a.id, v_site, r.q,
             (SELECT id FROM versions_nomenclature WHERE article_id = v_seau ORDER BY version DESC LIMIT 1), v_g_seau, 'FLEXIBLE',
             3, 'PLANIFIE', v_user, v_jour + (r.rang * interval '6 hours') + interval '6 hours', v_jour + (r.rang * interval '6 hours') + interval '11 hours'
      FROM articles a JOIN couleurs c ON c.id = a.couleur_id
      WHERE a.modele_id = v_seau AND c.code = r.code;
    END LOOP;
  END IF;
END $$;
