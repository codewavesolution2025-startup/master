-- ═══════════════════════════════════════════════════════════════════════════
-- Données de DÉMONSTRATION RH — qui fait quoi, où, sur quelle machine
-- Équipes des employés, habilitations et affectations d'exemple.
-- Marquées « [DEMO] » dans le commentaire → supprimables avec demo_rh_nettoyage.sql.
-- Relançable : ne crée rien en double. Ignore ce qui n'existe pas dans votre base.
-- ═══════════════════════════════════════════════════════════════════════════
DO $$
DECLARE
  r record;
  v_emp uuid; v_res uuid; v_val uuid0;
BEGIN
  -- ── Équipe et atelier de chaque employé ──────────────────────────────────
  UPDATE employes e SET equipe_id = q.id
  FROM (VALUES ('EMP-001','MATIN'),('EMP-002','MATIN'),('EMP-003','JOURNEE'),('EMP-004','JOURNEE'),
               ('EMP-005','JOURNEE'),('EMP-006','JOURNEE'),('EMP-007','MATIN'),('EMP-008','APRES_MIDI')) v(mat, eq)
  JOIN equipes q ON q.code = v.eq
  WHERE e.matricule = v.mat AND e.equipe_id IS NULL;

  UPDATE employes e SET atelier_id = a.id
  FROM ateliers a
  WHERE a.site_id = e.site_id AND e.service IN ('Production','Qualité','Logistique') AND e.atelier_id IS NULL;

  -- ── Habilitations (type : M = machine, P = poste, S = magasin) ───────────
  FOR r IN SELECT * FROM (VALUES
      ('EMP-001','M','M-TOUR-CNC-01','EXPERT',     NULL::int, NULL),
      ('EMP-001','M','M-FRAI-5AX-01','AUTONOME',   NULL, NULL),
      ('EMP-002','P','SOUD-TIG-01',  'EXPERT',     NULL, NULL),
      ('EMP-002','M','M-LASER-01',   'AUTONOME',   20,   NULL),       -- expire dans 20 jours
      ('EMP-003','M','M-CTRL-3D-01', 'EXPERT',     NULL, NULL),
      ('EMP-004','M','M-FRAI-5AX-01','FORMATEUR',  NULL, NULL),
      ('EMP-004','P','MONT-01',      'AUTONOME',   NULL, NULL),
      ('EMP-004','M','M-LASER-01',   'AUTONOME',   -10,  NULL),       -- expirée depuis 10 jours
      ('EMP-008','M','M-TOUR-CNC-01','APPRENTI',   180,  'EMP-001'),  -- validée par son tuteur
      ('EMP-007','S','MAG-USINE-A-MP',        'EXPERT',   NULL, NULL),
      ('EMP-007','S','MAG-USINE-A-PF',        'AUTONOME', NULL, NULL),
      ('EMP-007','S','MAG-USINE-A-RECEPTION', 'AUTONOME', NULL, NULL),
      ('EMP-007','S','BDL-MONT',              'AUTONOME', NULL, NULL),
      ('EMP-003','S','MAG-USINE-A-QUARANTAINE','AUTONOME', NULL, NULL)
    ) t(mat, typ, code, niveau, expire_j, valideur)
  LOOP
    SELECT id INTO v_emp FROM employes WHERE matricule = r.mat;
    v_res := CASE r.typ
      WHEN 'M' THEN (SELECT id FROM machines WHERE code = r.code)
      WHEN 'P' THEN (SELECT id FROM postes_charge WHERE code = r.code)
      ELSE (SELECT id FROM magasins WHERE code = r.code) END;
    CONTINUE WHEN v_emp IS NULL OR v_res IS NULL;
    v_val := (SELECT id FROM employes WHERE matricule = r.valideur);
    INSERT INTO habilitations (employe_id, machine_id, poste_charge_id, magasin_id, niveau, date_obtention, date_expiration, valide_par, commentaire)
    VALUES (v_emp,
            CASE WHEN r.typ = 'M' THEN v_res END, CASE WHEN r.typ = 'P' THEN v_res END, CASE WHEN r.typ = 'S' THEN v_res END,
            r.niveau, CURRENT_DATE - 400,
            CASE WHEN r.expire_j IS NOT NULL THEN CURRENT_DATE + r.expire_j END,
            v_val, '[DEMO]')
    ON CONFLICT DO NOTHING;
  END LOOP;

  -- ── Affectations en cours (type : M, P, S, A = atelier) ──────────────────
  FOR r IN SELECT * FROM (VALUES
      ('EMP-001','M','M-TOUR-CNC-01','OPERATEUR',  true),
      ('EMP-008','M','M-TOUR-CNC-01','OPERATEUR',  true),
      ('EMP-002','P','SOUD-TIG-01',  'OPERATEUR',  true),
      ('EMP-004','M','M-FRAI-5AX-01','REGLEUR',    true),
      ('EMP-004','M','M-LASER-01',   'OPERATEUR',  false),     -- habilitation expirée → alerte
      ('EMP-003','M','M-CTRL-3D-01', 'CONTROLEUR', true),
      ('EMP-005','A','ATL-USINE-A',  'RESPONSABLE',true),
      ('EMP-007','S','MAG-USINE-A-MP','MAGASINIER',true),
      ('EMP-007','S','BDL-MONT',     'CARISTE',    false)
    ) t(mat, typ, code, role, principale)
  LOOP
    SELECT id INTO v_emp FROM employes WHERE matricule = r.mat;
    v_res := CASE r.typ
      WHEN 'M' THEN (SELECT id FROM machines WHERE code = r.code)
      WHEN 'P' THEN (SELECT id FROM postes_charge WHERE code = r.code)
      WHEN 'A' THEN (SELECT id FROM ateliers WHERE code = r.code)
      ELSE (SELECT id FROM magasins WHERE code = r.code) END;
    CONTINUE WHEN v_emp IS NULL OR v_res IS NULL;
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM affectations a WHERE a.employe_id = v_emp AND a.commentaire = '[DEMO]'
        AND v_res IN (a.machine_id, a.poste_charge_id, a.magasin_id, a.atelier_id));
    INSERT INTO affectations (employe_id, machine_id, poste_charge_id, magasin_id, atelier_id, role, date_debut, principale, commentaire)
    VALUES (v_emp,
            CASE WHEN r.typ = 'M' THEN v_res END, CASE WHEN r.typ = 'P' THEN v_res END,
            CASE WHEN r.typ = 'S' THEN v_res END, CASE WHEN r.typ = 'A' THEN v_res END,
            r.role, CURRENT_DATE - 60, r.principale, '[DEMO]');
  END LOOP;

  -- Ancienne affectation terminée (historique)
  SELECT id INTO v_emp FROM employes WHERE matricule = 'EMP-001';
  SELECT id INTO v_res FROM machines WHERE code = 'M-FRAI-5AX-01';
  IF v_emp IS NOT NULL AND v_res IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM affectations WHERE employe_id = v_emp AND machine_id = v_res AND commentaire = '[DEMO]') THEN
    INSERT INTO affectations (employe_id, machine_id, role, date_debut, date_fin, commentaire)
    VALUES (v_emp, v_res, 'OPERATEUR', CURRENT_DATE - 240, CURRENT_DATE - 61, '[DEMO]');
  END IF;

  -- Opérations de fabrication déjà réalisées : opérateur retrouvé par l'affectation de la machine
  UPDATE of_operations op SET operateur_id = a.employe_id
  FROM affectations a
  WHERE op.operateur_id IS NULL AND op.statut IN ('EN_COURS','TERMINEE') AND a.commentaire = '[DEMO]'
    AND a.principale
    AND (a.machine_id = op.machine_id
         OR (op.machine_id IS NULL AND (a.poste_charge_id = op.poste_charge_id
             OR a.machine_id IN (SELECT id FROM machines WHERE poste_charge_id = op.poste_charge_id))));
END $$;
