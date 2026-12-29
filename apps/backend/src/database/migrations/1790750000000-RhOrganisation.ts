import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RH — qui fait quoi, où et sur quelle machine :
 *  - equipes : horaires (matin, après-midi, nuit, journée) ;
 *  - habilitations : qui est autorisé sur quel poste, quelle machine, quel magasin (niveau, expiration) ;
 *  - affectations : qui est affecté où (poste, machine, magasin, atelier), avec quel rôle, sur quelle période ;
 *  - employes.utilisateur_id : lien entre le compte de connexion et la fiche employé (traçabilité des actions) ;
 *  - of_operations.operateur_id : l'employé qui a réalisé l'ordre de travail.
 */
export class RhOrganisation1790750000000 implements MigrationInterface {
  name = 'RhOrganisation1790750000000';

  public async up(q: QueryRunner): Promise<void> {
    // La table employes est souvent créée par rh.sql avec le compte postgres :
    // le compte de l'application ne peut alors pas la modifier (« doit être le propriétaire »).
    const [prop] = await q.query(`
      SELECT tableowner AS proprietaire, current_user AS moi,
             pg_has_role(current_user, tableowner, 'USAGE') AS autorise
      FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'employes'`);
    if (prop && !prop.autorise) {
      throw new Error(
        `La table employes appartient à « ${prop.proprietaire} » et non à « ${prop.moi} » (compte de l'application). ` +
        `Exécutez une fois, depuis apps/backend : node scripts/fix-proprietaire-rh.js ${prop.proprietaire} ` +
        `(mot de passe du compte ${prop.proprietaire} demandé), puis relancez la migration.`,
      );
    }

    await q.query(`
      CREATE TABLE IF NOT EXISTS employes (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        matricule varchar(20) NOT NULL UNIQUE,
        nom varchar(100) NOT NULL,
        prenom varchar(100) NOT NULL,
        email varchar(150) UNIQUE,
        telephone varchar(20),
        date_embauche date NOT NULL DEFAULT CURRENT_DATE,
        poste varchar(100) NOT NULL DEFAULT '',
        service varchar(100),
        site_id uuid REFERENCES sites(id),
        taux_horaire numeric(10,4) NOT NULL DEFAULT 0,
        created_at timestamptz DEFAULT now(),
        updated_at timestamptz DEFAULT now()
      );

      -- ── Équipes (horaires) ───────────────────────────────────────────────
      CREATE TABLE equipes (
        id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code        varchar(20) NOT NULL UNIQUE,
        libelle     varchar(80) NOT NULL,
        site_id     uuid REFERENCES sites(id) ON DELETE CASCADE,
        heure_debut time NOT NULL,
        heure_fin   time NOT NULL,
        jours       smallint[] NOT NULL DEFAULT '{1,2,3,4,5}',
        couleur     varchar(9) NOT NULL DEFAULT '#4FC3F7',
        actif       boolean NOT NULL DEFAULT true
      );
      COMMENT ON COLUMN equipes.jours IS '1 = lundi … 7 = dimanche';
      INSERT INTO equipes (code, libelle, heure_debut, heure_fin, couleur) VALUES
        ('MATIN', 'Équipe du matin', '06:00', '14:00', '#FCD34D'),
        ('APRES_MIDI', 'Équipe d''après-midi', '14:00', '22:00', '#FB923C'),
        ('NUIT', 'Équipe de nuit', '22:00', '06:00', '#A78BFA'),
        ('JOURNEE', 'Horaire de journée', '08:00', '17:00', '#4FC3F7');

      -- ── Fiche employé : compte de connexion, équipe, atelier ─────────────
      ALTER TABLE employes
        ADD COLUMN utilisateur_id uuid UNIQUE REFERENCES utilisateurs(id) ON DELETE SET NULL,
        ADD COLUMN equipe_id uuid REFERENCES equipes(id) ON DELETE SET NULL,
        ADD COLUMN atelier_id uuid REFERENCES ateliers(id) ON DELETE SET NULL;
      -- Reprise : lien par l'adresse e-mail
      UPDATE employes e SET utilisateur_id = u.id
      FROM utilisateurs u WHERE lower(u.email) = lower(e.email) AND e.utilisateur_id IS NULL;

      -- ── Habilitations : qui peut travailler sur quoi ─────────────────────
      CREATE TABLE habilitations (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        employe_id       uuid NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
        poste_charge_id  uuid REFERENCES postes_charge(id) ON DELETE CASCADE,
        machine_id       uuid REFERENCES machines(id) ON DELETE CASCADE,
        magasin_id       uuid REFERENCES magasins(id) ON DELETE CASCADE,
        niveau           varchar(10) NOT NULL DEFAULT 'AUTONOME'
                         CHECK (niveau IN ('APPRENTI','AUTONOME','EXPERT','FORMATEUR')),
        date_obtention   date NOT NULL DEFAULT CURRENT_DATE,
        date_expiration  date,
        valide_par       uuid REFERENCES employes(id) ON DELETE SET NULL,
        commentaire      text,
        created_at       timestamp NOT NULL DEFAULT now(),
        CHECK (num_nonnulls(poste_charge_id, machine_id, magasin_id) = 1),
        CHECK (date_expiration IS NULL OR date_expiration >= date_obtention)
      );
      CREATE UNIQUE INDEX uq_habilitation_poste ON habilitations (employe_id, poste_charge_id) WHERE poste_charge_id IS NOT NULL;
      CREATE UNIQUE INDEX uq_habilitation_machine ON habilitations (employe_id, machine_id) WHERE machine_id IS NOT NULL;
      CREATE UNIQUE INDEX uq_habilitation_magasin ON habilitations (employe_id, magasin_id) WHERE magasin_id IS NOT NULL;
      COMMENT ON TABLE habilitations IS 'Autorisation d''un employé sur un poste, une machine ou un magasin';

      -- ── Affectations : qui est affecté où, avec quel rôle, sur quelle période ──
      CREATE TABLE affectations (
        id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        employe_id       uuid NOT NULL REFERENCES employes(id) ON DELETE CASCADE,
        poste_charge_id  uuid REFERENCES postes_charge(id) ON DELETE CASCADE,
        machine_id       uuid REFERENCES machines(id) ON DELETE CASCADE,
        magasin_id       uuid REFERENCES magasins(id) ON DELETE CASCADE,
        atelier_id       uuid REFERENCES ateliers(id) ON DELETE CASCADE,
        role             varchar(15) NOT NULL DEFAULT 'OPERATEUR'
                         CHECK (role IN ('OPERATEUR','REGLEUR','CHEF_EQUIPE','CONTROLEUR','MAGASINIER','CARISTE','MAINTENANCE','RESPONSABLE')),
        equipe_id        uuid REFERENCES equipes(id) ON DELETE SET NULL,
        date_debut       date NOT NULL DEFAULT CURRENT_DATE,
        date_fin         date,
        principale       boolean NOT NULL DEFAULT false,
        commentaire      text,
        created_by       uuid,
        created_at       timestamp NOT NULL DEFAULT now(),
        CHECK (num_nonnulls(poste_charge_id, machine_id, magasin_id, atelier_id) = 1),
        CHECK (date_fin IS NULL OR date_fin >= date_debut)
      );
      CREATE INDEX idx_affectations_employe ON affectations (employe_id, date_debut);
      CREATE INDEX idx_affectations_periode ON affectations (date_debut, date_fin);
      COMMENT ON TABLE affectations IS 'Affectation d''un employé à un poste, une machine, un magasin ou un atelier ; date_fin vide = en cours';

      -- ── Ordres de travail : l'opérateur qui les réalise ──────────────────
      ALTER TABLE of_operations ADD COLUMN operateur_id uuid REFERENCES employes(id) ON DELETE SET NULL;
      CREATE INDEX idx_of_operations_operateur ON of_operations (operateur_id) WHERE operateur_id IS NOT NULL;
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE of_operations DROP COLUMN IF EXISTS operateur_id;
      DROP TABLE IF EXISTS affectations;
      DROP TABLE IF EXISTS habilitations;
      ALTER TABLE employes DROP COLUMN IF EXISTS atelier_id, DROP COLUMN IF EXISTS equipe_id, DROP COLUMN IF EXISTS utilisateur_id;
      DROP TABLE IF EXISTS equipes;
    `);
  }
}
