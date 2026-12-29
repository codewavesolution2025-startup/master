import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Module Ventes : devis → commande → livraison → facture → règlement.
 *
 * - Numérotation continue par type et par année (compteurs_documents + fn_prochain_numero),
 *   obligatoire pour les factures ; les compteurs repartent des références existantes.
 * - Tarifs : prix de vente de base sur l'article, tarifs clients (par quantité, période), remise client.
 * - Devis et lignes ; commandes enrichies (devis d'origine, site d'expédition, remise, TVA).
 * - Factures / avoirs, lignes (une ligne de BL ne peut être facturée qu'une fois), règlements.
 * - Paramètres de la société (mentions légales des documents).
 */
export class VentesFacturation1790650000000 implements MigrationInterface {
  name = 'VentesFacturation1790650000000';

  public async up(q: QueryRunner): Promise<void> {
    // Nouveaux statuts de commande (non utilisés dans cette transaction : autorisé par PostgreSQL ≥ 12)
    await q.query(`ALTER TYPE statut_commande_client ADD VALUE IF NOT EXISTS 'PARTIELLEMENT_EXPEDIEE' AFTER 'PREPAREE'`);
    await q.query(`ALTER TYPE statut_commande_client ADD VALUE IF NOT EXISTS 'ANNULEE'`);

    await q.query(`
      -- ── Numérotation continue ────────────────────────────────────────────
      CREATE TABLE compteurs_documents (
        type    varchar(10) NOT NULL,
        annee   int NOT NULL,
        dernier int NOT NULL DEFAULT 0,
        PRIMARY KEY (type, annee)
      );

      CREATE OR REPLACE FUNCTION fn_prochain_numero(p_type varchar, p_date date DEFAULT CURRENT_DATE)
      RETURNS varchar LANGUAGE plpgsql AS $$
      DECLARE
        v_annee int := EXTRACT(YEAR FROM p_date)::int;
        v_num int;
      BEGIN
        INSERT INTO compteurs_documents (type, annee, dernier) VALUES (p_type, v_annee, 1)
        ON CONFLICT (type, annee) DO UPDATE SET dernier = compteurs_documents.dernier + 1
        RETURNING dernier INTO v_num;
        RETURN p_type || '-' || v_annee || '-' || lpad(v_num::text, 5, '0');
      END $$;

      -- Reprise : les compteurs repartent du plus grand numéro existant
      INSERT INTO compteurs_documents (type, annee, dernier)
      SELECT t.type, t.annee, MAX(t.num) FROM (
        SELECT 'CC' AS type, (regexp_match(reference, '^CC-(\\d{4})-(\\d+)$'))[1]::int AS annee,
               (regexp_match(reference, '^CC-(\\d{4})-(\\d+)$'))[2]::int AS num
        FROM commandes_clients WHERE reference ~ '^CC-\\d{4}-\\d+$'
        UNION ALL
        SELECT 'BL', (regexp_match(reference, '^BL-(\\d{4})-(\\d+)$'))[1]::int,
               (regexp_match(reference, '^BL-(\\d{4})-(\\d+)$'))[2]::int
        FROM bons_livraison WHERE reference ~ '^BL-\\d{4}-\\d+$'
      ) t GROUP BY t.type, t.annee;

      -- ── Paramètres société (une seule ligne) ─────────────────────────────
      CREATE TABLE parametres_societe (
        id                 int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        raison_sociale     varchar(150) NOT NULL DEFAULT 'Ma société',
        forme_juridique    varchar(50),
        capital            varchar(30),
        siret              varchar(14),
        rcs                varchar(80),
        tva_intracom       varchar(20),
        adresse            text,
        code_postal        varchar(10),
        ville              varchar(80),
        pays               varchar(50) DEFAULT 'France',
        telephone          varchar(30),
        email              varchar(150),
        site_web           varchar(150),
        iban               varchar(34),
        bic                varchar(11),
        mentions_facture   text DEFAULT 'En cas de retard de paiement : pénalités au taux de 3 fois le taux d''intérêt légal et indemnité forfaitaire de 40 € pour frais de recouvrement (art. L441-10 du Code de commerce). Pas d''escompte pour paiement anticipé.',
        validite_devis_jours int NOT NULL DEFAULT 30,
        updated_at         timestamp NOT NULL DEFAULT now()
      );
      INSERT INTO parametres_societe (id) VALUES (1);

      -- ── Tarifs ───────────────────────────────────────────────────────────
      ALTER TABLE articles ADD COLUMN prix_vente numeric(14,4) NOT NULL DEFAULT 0 CHECK (prix_vente >= 0);
      ALTER TABLE clients
        ADD COLUMN tva_intracom varchar(20),
        ADD COLUMN code_postal varchar(10),
        ADD COLUMN remise_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (remise_pct BETWEEN 0 AND 100),
        ADD COLUMN exonere_tva boolean NOT NULL DEFAULT false;
      COMMENT ON COLUMN clients.exonere_tva IS 'Client exonéré (export, autoliquidation intracommunautaire) : TVA à 0';

      CREATE TABLE tarifs_clients (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        client_id      uuid REFERENCES clients(id) ON DELETE CASCADE,
        article_id     uuid NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
        quantite_min   numeric(12,3) NOT NULL DEFAULT 1 CHECK (quantite_min > 0),
        prix_unitaire  numeric(14,4) NOT NULL CHECK (prix_unitaire >= 0),
        remise_pct     numeric(5,2) NOT NULL DEFAULT 0 CHECK (remise_pct BETWEEN 0 AND 100),
        date_debut     date,
        date_fin       date,
        actif          boolean NOT NULL DEFAULT true,
        created_at     timestamp NOT NULL DEFAULT now(),
        CHECK (date_fin IS NULL OR date_debut IS NULL OR date_fin >= date_debut)
      );
      CREATE INDEX idx_tarifs_article ON tarifs_clients (article_id, client_id);
      COMMENT ON TABLE tarifs_clients IS 'Prix de vente négociés ; client_id NULL = tarif général (par quantité)';

      -- ── Devis ────────────────────────────────────────────────────────────
      CREATE TABLE devis (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reference       varchar(30) NOT NULL UNIQUE,
        client_id       uuid NOT NULL REFERENCES clients(id),
        statut          varchar(12) NOT NULL DEFAULT 'BROUILLON'
                        CHECK (statut IN ('BROUILLON','ENVOYE','ACCEPTE','REFUSE','EXPIRE','TRANSFORME')),
        date_devis      date NOT NULL DEFAULT CURRENT_DATE,
        date_validite   date,
        ref_client      varchar(60),
        conditions      text,
        notes           text,
        montant_ht      numeric(14,2) NOT NULL DEFAULT 0,
        montant_tva     numeric(14,2) NOT NULL DEFAULT 0,
        montant_ttc     numeric(14,2) NOT NULL DEFAULT 0,
        commande_id     uuid REFERENCES commandes_clients(id) ON DELETE SET NULL,
        motif_refus     varchar(200),
        created_by      uuid,
        created_at      timestamp NOT NULL DEFAULT now(),
        updated_at      timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_devis_client ON devis (client_id);

      CREATE TABLE lignes_devis (
        id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        devis_id       uuid NOT NULL REFERENCES devis(id) ON DELETE CASCADE,
        num_ligne      int NOT NULL,
        article_id     uuid NOT NULL REFERENCES articles(id),
        designation    varchar(200),
        quantite       numeric(12,3) NOT NULL CHECK (quantite > 0),
        prix_unitaire  numeric(14,4) NOT NULL CHECK (prix_unitaire >= 0),
        remise_pct     numeric(5,2) NOT NULL DEFAULT 0 CHECK (remise_pct BETWEEN 0 AND 100),
        taux_tva       numeric(5,2) NOT NULL DEFAULT 20,
        delai_jours    int
      );
      CREATE INDEX idx_lignes_devis ON lignes_devis (devis_id);

      -- ── Commandes : compléments ──────────────────────────────────────────
      ALTER TABLE commandes_clients
        ADD COLUMN devis_id uuid REFERENCES devis(id) ON DELETE SET NULL,
        ADD COLUMN site_id uuid REFERENCES sites(id),
        ADD COLUMN montant_tva numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN montant_ttc numeric(14,2) NOT NULL DEFAULT 0;
      ALTER TABLE lignes_commande_client
        ADD COLUMN remise_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (remise_pct BETWEEN 0 AND 100),
        ADD COLUMN taux_tva numeric(5,2) NOT NULL DEFAULT 20;
      ALTER TABLE lignes_bl ADD COLUMN ligne_commande_id uuid REFERENCES lignes_commande_client(id) ON DELETE SET NULL;

      -- Reprise : TVA des lignes existantes = TVA de l'article ; montants recalculés
      UPDATE lignes_commande_client l SET taux_tva = a.taux_tva FROM articles a WHERE a.id = l.article_id;
      UPDATE commandes_clients c SET
        montant_ht  = COALESCE(t.ht, 0),
        montant_tva = COALESCE(t.tva, 0),
        montant_ttc = COALESCE(t.ht, 0) + COALESCE(t.tva, 0)
      FROM (
        SELECT commande_id,
               ROUND(SUM(quantite_commandee * prix_unitaire * (1 - remise_pct / 100)), 2) AS ht,
               ROUND(SUM(quantite_commandee * prix_unitaire * (1 - remise_pct / 100) * taux_tva / 100), 2) AS tva
        FROM lignes_commande_client GROUP BY commande_id
      ) t WHERE t.commande_id = c.id;

      -- ── Factures et avoirs ───────────────────────────────────────────────
      CREATE TABLE factures (
        id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        reference           varchar(30) UNIQUE,
        type                varchar(7) NOT NULL DEFAULT 'FACTURE' CHECK (type IN ('FACTURE','AVOIR')),
        statut              varchar(20) NOT NULL DEFAULT 'BROUILLON'
                            CHECK (statut IN ('BROUILLON','EMISE','PARTIELLEMENT_PAYEE','PAYEE','ANNULEE')),
        client_id           uuid NOT NULL REFERENCES clients(id),
        commande_id         uuid REFERENCES commandes_clients(id) ON DELETE SET NULL,
        facture_origine_id  uuid REFERENCES factures(id),
        date_facture        date,
        date_echeance       date,
        montant_ht          numeric(14,2) NOT NULL DEFAULT 0,
        montant_tva         numeric(14,2) NOT NULL DEFAULT 0,
        montant_ttc         numeric(14,2) NOT NULL DEFAULT 0,
        montant_regle       numeric(14,2) NOT NULL DEFAULT 0,
        notes               text,
        emise_par           uuid,
        emise_le            timestamp,
        created_by          uuid,
        created_at          timestamp NOT NULL DEFAULT now(),
        CHECK (statut = 'BROUILLON' OR reference IS NOT NULL),
        CHECK (type = 'FACTURE' OR facture_origine_id IS NOT NULL)
      );
      CREATE INDEX idx_factures_client ON factures (client_id, statut);
      CREATE INDEX idx_factures_echeance ON factures (date_echeance) WHERE statut IN ('EMISE','PARTIELLEMENT_PAYEE');
      COMMENT ON TABLE factures IS 'Factures et avoirs ; numéro attribué à l''émission (numérotation continue), plus modifiables ensuite';

      CREATE TABLE lignes_facture (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        facture_id         uuid NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
        num_ligne          int NOT NULL,
        article_id         uuid REFERENCES articles(id),
        designation        varchar(200) NOT NULL,
        quantite           numeric(12,3) NOT NULL CHECK (quantite > 0),
        prix_unitaire      numeric(14,4) NOT NULL CHECK (prix_unitaire >= 0),
        remise_pct         numeric(5,2) NOT NULL DEFAULT 0 CHECK (remise_pct BETWEEN 0 AND 100),
        taux_tva           numeric(5,2) NOT NULL DEFAULT 20,
        montant_ht         numeric(14,2) NOT NULL DEFAULT 0,
        ligne_bl_id        uuid REFERENCES lignes_bl(id),
        ligne_commande_id  uuid REFERENCES lignes_commande_client(id) ON DELETE SET NULL
      );
      CREATE INDEX idx_lignes_facture ON lignes_facture (facture_id);
      -- Une ligne de BL n'est facturée qu'une fois
      CREATE UNIQUE INDEX uq_lignes_facture_bl ON lignes_facture (ligne_bl_id) WHERE ligne_bl_id IS NOT NULL;

      CREATE TABLE reglements (
        id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        facture_id      uuid NOT NULL REFERENCES factures(id),
        date_reglement  date NOT NULL DEFAULT CURRENT_DATE,
        montant         numeric(14,2) NOT NULL CHECK (montant > 0),
        mode            varchar(10) NOT NULL DEFAULT 'VIREMENT'
                        CHECK (mode IN ('VIREMENT','CHEQUE','CB','ESPECES','TRAITE','LCR','AVOIR','AUTRE')),
        reference       varchar(60),
        created_by      uuid,
        created_at      timestamp NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_reglements_facture ON reglements (facture_id);
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE IF EXISTS reglements;
      DROP TABLE IF EXISTS lignes_facture;
      DROP TABLE IF EXISTS factures;
      ALTER TABLE lignes_bl DROP COLUMN IF EXISTS ligne_commande_id;
      ALTER TABLE lignes_commande_client DROP COLUMN IF EXISTS taux_tva, DROP COLUMN IF EXISTS remise_pct;
      ALTER TABLE commandes_clients DROP COLUMN IF EXISTS montant_ttc, DROP COLUMN IF EXISTS montant_tva,
        DROP COLUMN IF EXISTS site_id, DROP COLUMN IF EXISTS devis_id;
      DROP TABLE IF EXISTS lignes_devis;
      DROP TABLE IF EXISTS devis;
      DROP TABLE IF EXISTS tarifs_clients;
      ALTER TABLE clients DROP COLUMN IF EXISTS exonere_tva, DROP COLUMN IF EXISTS remise_pct,
        DROP COLUMN IF EXISTS code_postal, DROP COLUMN IF EXISTS tva_intracom;
      ALTER TABLE articles DROP COLUMN IF EXISTS prix_vente;
      DROP TABLE IF EXISTS parametres_societe;
      DROP FUNCTION IF EXISTS fn_prochain_numero(varchar, date);
      DROP TABLE IF EXISTS compteurs_documents;
      -- Les valeurs ajoutées à statut_commande_client restent (PostgreSQL ne sait pas les retirer)
    `);
  }
}
