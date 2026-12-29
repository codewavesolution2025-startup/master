import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Connexion des machines / automates (IIoT).
 *
 * - `connexions_machine` : une connexion par machine (protocole, adresse, jeton de la passerelle,
 *   cadence nominale, dernier état remonté, compteurs cumulés).
 * - `evenements_machine` : journal brut des signaux reçus (état, comptage, alarme).
 * - `arrets_production.source` : MANUEL (saisi) ou AUTOMATE (détecté) + code alarme.
 * - Motif « AUTO_NQ » : arrêt détecté par l'automate, à requalifier par l'opérateur.
 */
export class ConnexionMachines1790600000000 implements MigrationInterface {
  name = 'ConnexionMachines1790600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE connexions_machine (
        id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        machine_id             uuid NOT NULL UNIQUE REFERENCES machines(id) ON DELETE CASCADE,
        protocole              varchar(15) NOT NULL DEFAULT 'SIMULATEUR'
                               CHECK (protocole IN ('SIMULATEUR','HTTP','MQTT','OPC_UA','MODBUS_TCP')),
        adresse                varchar(255),
        configuration          jsonb NOT NULL DEFAULT '{}'::jsonb,
        jeton                  varchar(64) NOT NULL UNIQUE,
        cadence_nominale       numeric(10,2) NOT NULL DEFAULT 60 CHECK (cadence_nominale > 0),
        actif                  boolean NOT NULL DEFAULT true,
        etat_courant           varchar(10) NOT NULL DEFAULT 'INCONNU'
                               CHECK (etat_courant IN ('MARCHE','ARRET','DEFAUT','INCONNU')),
        depuis                 timestamp,
        alarme_courante        varchar(50),
        compteur_bonnes        numeric(14,3) NOT NULL DEFAULT 0,
        compteur_rebuts        numeric(14,3) NOT NULL DEFAULT 0,
        derniere_communication timestamp,
        created_at             timestamp NOT NULL DEFAULT now(),
        updated_at             timestamp NOT NULL DEFAULT now()
      );
      COMMENT ON TABLE connexions_machine IS 'Connexion d''une machine à l''ERP (automate, passerelle ou simulateur)';
      COMMENT ON COLUMN connexions_machine.cadence_nominale IS 'Pièces par heure à vitesse nominale';

      CREATE TABLE evenements_machine (
        id              bigserial PRIMARY KEY,
        machine_id      uuid NOT NULL REFERENCES machines(id) ON DELETE CASCADE,
        horodatage      timestamp NOT NULL,
        type            varchar(10) NOT NULL CHECK (type IN ('ETAT','COMPTAGE','ALARME','CONNEXION')),
        etat            varchar(10),
        code_alarme     varchar(50),
        quantite_bonne  numeric(12,3),
        quantite_rebut  numeric(12,3),
        donnees         jsonb,
        recu_le         timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_evenements_machine ON evenements_machine (machine_id, horodatage DESC);

      ALTER TABLE arrets_production
        ADD COLUMN source varchar(10) NOT NULL DEFAULT 'MANUEL' CHECK (source IN ('MANUEL','AUTOMATE')),
        ADD COLUMN code_alarme varchar(50);

      INSERT INTO motifs (code, libelle, categorie)
      VALUES ('AUTO_NQ', 'Arrêt automate non qualifié', 'ARRET')
      ON CONFLICT (code) DO NOTHING;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE arrets_production DROP COLUMN IF EXISTS code_alarme, DROP COLUMN IF EXISTS source;
      DROP TABLE IF EXISTS evenements_machine;
      DROP TABLE IF EXISTS connexions_machine;
      DELETE FROM motifs m WHERE m.code = 'AUTO_NQ'
        AND NOT EXISTS (SELECT 1 FROM arrets_production a WHERE a.motif_id = m.id);
    `);
  }
}
