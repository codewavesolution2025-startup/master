-- ═══════════════════════════════════════════════════════════════════════════
-- Données de DÉMONSTRATION pour le TRS : 20 jours ouvrés de production et d'arrêts
-- Marquées « [DEMO] » dans le commentaire → supprimables avec le script de nettoyage.
-- ═══════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  v_user uuid := (SELECT id FROM utilisateurs WHERE role = 'ADMIN' ORDER BY created_at LIMIT 1);
  v_jour date;
  r record;
  v_qte int;
  v_of uuid;
BEGIN
  FOR v_jour IN
    SELECT d::date FROM generate_series(CURRENT_DATE - 28, CURRENT_DATE - 1, INTERVAL '1 day') d
    WHERE EXTRACT(ISODOW FROM d) <= 5
  LOOP
    -- Production : une déclaration par poste ayant une opération de gamme
    FOR r IN
      SELECT DISTINCT ON (og.poste_charge_id) og.id AS op_id, og.gamme_id, og.temps_unitaire, p.capacite_h_jour
      FROM operations_gamme og JOIN postes_charge p ON p.id = og.poste_charge_id
      WHERE p.actif AND og.temps_unitaire > 0
      ORDER BY og.poste_charge_id, og.numero_op
    LOOP
      SELECT id INTO v_of FROM ordres_fabrication
      WHERE statut NOT IN ('CLOS', 'ANNULE')
      ORDER BY (gamme_id = r.gamme_id) DESC NULLS LAST, created_at LIMIT 1;

      -- Cadence réaliste : 60 à 85 % du temps d'ouverture
      v_qte := floor(r.capacite_h_jour * 60 * (0.60 + random() * 0.25) / r.temps_unitaire);
      INSERT INTO declarations_production
        (of_id, operation_id, date_declaration, operateur_id, quantite_produite, quantite_rebut,
         temps_production, commentaire)
      VALUES (v_of, r.op_id, v_jour + TIME '16:00', v_user,
              v_qte, CASE WHEN random() < 0.35 THEN 1 + floor(random() * 2) ELSE 0 END,
              v_qte * r.temps_unitaire, '[DEMO] Production journalière');
    END LOOP;

    -- Arrêts : 0 à 2 par poste machine et par jour
    FOR r IN SELECT id FROM postes_charge WHERE actif AND type = 'MACHINE' LOOP
      IF random() < 0.55 THEN
        INSERT INTO arrets_production (poste_charge_id, machine_id, motif_id, date_debut, date_fin, commentaire, created_by)
        SELECT r.id,
               (SELECT id FROM machines WHERE poste_charge_id = r.id LIMIT 1),
               (SELECT id FROM motifs WHERE categorie = 'ARRET'
                ORDER BY CASE code WHEN 'REGLAGE' THEN random() * 0.5 WHEN 'PANNE' THEN random() * 1.2 ELSE random() * 2 END LIMIT 1),
               d, d + make_interval(mins => (15 + floor(random() * 75))::int),
               '[DEMO] Arrêt', v_user
        FROM (SELECT v_jour + TIME '08:00' + make_interval(mins => floor(random() * 420)::int) AS d) x;
      END IF;
    END LOOP;
  END LOOP;
END $$;

SELECT 'déclarations' AS type, count(*) FROM declarations_production WHERE commentaire LIKE '[DEMO]%'
UNION ALL SELECT 'arrêts', count(*) FROM arrets_production WHERE commentaire LIKE '[DEMO]%';
