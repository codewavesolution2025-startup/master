-- Supprime les données de démonstration TRS
DELETE FROM declarations_production WHERE commentaire LIKE '[DEMO]%';
DELETE FROM arrets_production WHERE commentaire LIKE '[DEMO]%';
