-- ═══════════════════════════════════════════════════════════════════════════
-- Donne au compte de l'application la propriété des tables et types RH
-- (créés par rh.sql avec le compte postgres). À lancer une seule fois :
--
--   psql -U postgres -d supply_chain -v role=<DB_USER du .env> -f infra/postgres/fix_proprietaire_rh.sql
--
-- Sans risque : ne modifie aucune donnée, ignore ce qui n'existe pas.
-- ═══════════════════════════════════════════════════════════════════════════
\if :{?role}
\else
  \echo 'Indiquez le compte de l''application : -v role=<DB_USER>'
  \quit
\endif

SELECT set_config('fix.role', :'role', false);

DO $$
DECLARE
  v_role text := current_setting('fix.role');
  v_nom  text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
    RAISE EXCEPTION 'Le compte « % » n''existe pas', v_role;
  END IF;
  FOREACH v_nom IN ARRAY ARRAY['employes','presences','conges','competences','employe_competences',
                               'formations','employe_formations','fiches_paie'] LOOP
    IF to_regclass(format('%I', v_nom)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I OWNER TO %I', v_nom, v_role);
      RAISE NOTICE 'table % → %', v_nom, v_role;
    END IF;
  END LOOP;
  FOREACH v_nom IN ARRAY ARRAY['statut_employe','type_contrat','statut_conge','type_absence',
                               'niveau_competence','statut_formation'] LOOP
    IF to_regtype(v_nom) IS NOT NULL THEN
      EXECUTE format('ALTER TYPE %I OWNER TO %I', v_nom, v_role);
      RAISE NOTICE 'type % → %', v_nom, v_role;
    END IF;
  END LOOP;
END $$;
