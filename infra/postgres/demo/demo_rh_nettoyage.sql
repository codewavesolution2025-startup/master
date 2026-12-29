-- Supprime les données de démonstration RH créées par demo_rh.sql
-- (les équipes des employés et les opérateurs des opérations sont conservés)
DELETE FROM affectations WHERE commentaire = '[DEMO]';
DELETE FROM habilitations WHERE commentaire = '[DEMO]';
