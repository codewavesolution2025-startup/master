import {
  Entity, PrimaryGeneratedColumn, PrimaryColumn, Column,
  CreateDateColumn, UpdateDateColumn, ManyToOne, OneToMany, JoinColumn, Index,
} from 'typeorm';
import { Article } from './article.entity';
import { Client } from './fournisseur.entity';
import { CommandeClient, LigneBl, LigneCommandeClient } from './expedition.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Ventes : devis, tarifs clients, factures / avoirs, règlements, paramètres société
// ═══════════════════════════════════════════════════════════════════════════

export const STATUTS_DEVIS = ['BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'EXPIRE', 'TRANSFORME'] as const;
export type StatutDevis = typeof STATUTS_DEVIS[number];

export const STATUTS_FACTURE = ['BROUILLON', 'EMISE', 'PARTIELLEMENT_PAYEE', 'PAYEE', 'ANNULEE'] as const;
export type StatutFacture = typeof STATUTS_FACTURE[number];
export type TypeFacture = 'FACTURE' | 'AVOIR';

export const MODES_REGLEMENT = ['VIREMENT', 'CHEQUE', 'CB', 'ESPECES', 'TRAITE', 'LCR', 'AVOIR', 'AUTRE'] as const;
export type ModeReglement = typeof MODES_REGLEMENT[number];

const dec = (precision: number, scale: number, name?: string) =>
  ({ type: 'decimal' as const, precision, scale, ...(name ? { name } : {}) });

@Entity('parametres_societe')
export class ParametresSociete {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  @Column({ name: 'raison_sociale', type: 'varchar', length: 150 }) raisonSociale: string;
  @Column({ name: 'forme_juridique', type: 'varchar', length: 50, nullable: true }) formeJuridique: string;
  @Column({ type: 'varchar', length: 30, nullable: true }) capital: string;
  @Column({ type: 'varchar', length: 14, nullable: true }) siret: string;
  @Column({ type: 'varchar', length: 80, nullable: true }) rcs: string;
  @Column({ name: 'tva_intracom', type: 'varchar', length: 20, nullable: true }) tvaIntracom: string;
  @Column({ type: 'text', nullable: true }) adresse: string;
  @Column({ name: 'code_postal', type: 'varchar', length: 10, nullable: true }) codePostal: string;
  @Column({ type: 'varchar', length: 80, nullable: true }) ville: string;
  @Column({ type: 'varchar', length: 50, nullable: true }) pays: string;
  @Column({ type: 'varchar', length: 30, nullable: true }) telephone: string;
  @Column({ type: 'varchar', length: 150, nullable: true }) email: string;
  @Column({ name: 'site_web', type: 'varchar', length: 150, nullable: true }) siteWeb: string;
  @Column({ type: 'varchar', length: 34, nullable: true }) iban: string;
  @Column({ type: 'varchar', length: 11, nullable: true }) bic: string;
  @Column({ name: 'mentions_facture', type: 'text', nullable: true }) mentionsFacture: string;
  @Column({ name: 'validite_devis_jours', type: 'int', default: 30 }) validiteDevisJours: number;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
}

@Entity('tarifs_clients')
@Index(['articleId', 'clientId'])
export class TarifClient {
  @PrimaryGeneratedColumn('uuid') id: string;

  /** NULL = tarif général (prix par quantité pour tous les clients) */
  @Column({ name: 'client_id', type: 'uuid', nullable: true }) clientId: string | null;
  @ManyToOne(() => Client, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' }) client: Client;

  @Column({ name: 'article_id', type: 'uuid' }) articleId: string;
  @ManyToOne(() => Article, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'article_id' }) article: Article;

  @Column(dec(12, 3, 'quantite_min')) quantiteMin: number;
  @Column(dec(14, 4, 'prix_unitaire')) prixUnitaire: number;
  @Column(dec(5, 2, 'remise_pct')) remisePct: number;
  @Column({ name: 'date_debut', type: 'date', nullable: true }) dateDebut: string | null;
  @Column({ name: 'date_fin', type: 'date', nullable: true }) dateFin: string | null;
  @Column({ default: true }) actif: boolean;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
}

@Entity('devis')
export class Devis {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 30, unique: true }) reference: string;

  @Column({ name: 'client_id', type: 'uuid' }) clientId: string;
  @ManyToOne(() => Client) @JoinColumn({ name: 'client_id' }) client: Client;

  @Column({ type: 'varchar', length: 12, default: 'BROUILLON' }) statut: StatutDevis;
  @Column({ name: 'date_devis', type: 'date' }) dateDevis: string;
  @Column({ name: 'date_validite', type: 'date', nullable: true }) dateValidite: string | null;
  @Column({ name: 'ref_client', type: 'varchar', length: 60, nullable: true }) refClient: string;
  @Column({ type: 'text', nullable: true }) conditions: string;
  @Column({ type: 'text', nullable: true }) notes: string;
  @Column(dec(14, 2, 'montant_ht')) montantHt: number;
  @Column(dec(14, 2, 'montant_tva')) montantTva: number;
  @Column(dec(14, 2, 'montant_ttc')) montantTtc: number;

  @Column({ name: 'commande_id', type: 'uuid', nullable: true }) commandeId: string | null;
  @ManyToOne(() => CommandeClient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'commande_id' }) commande: CommandeClient;

  @Column({ name: 'motif_refus', type: 'varchar', length: 200, nullable: true }) motifRefus: string | null;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;

  @OneToMany(() => LigneDevis, (l) => l.devis) lignes: LigneDevis[];
}

@Entity('lignes_devis')
export class LigneDevis {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'devis_id', type: 'uuid' }) devisId: string;
  @ManyToOne(() => Devis, (d) => d.lignes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'devis_id' }) devis: Devis;
  @Column({ name: 'num_ligne', type: 'int' }) numLigne: number;
  @Column({ name: 'article_id', type: 'uuid' }) articleId: string;
  @ManyToOne(() => Article) @JoinColumn({ name: 'article_id' }) article: Article;
  @Column({ type: 'varchar', length: 200, nullable: true }) designation: string;
  @Column(dec(12, 3)) quantite: number;
  @Column(dec(14, 4, 'prix_unitaire')) prixUnitaire: number;
  @Column(dec(5, 2, 'remise_pct')) remisePct: number;
  @Column(dec(5, 2, 'taux_tva')) tauxTva: number;
  @Column({ name: 'delai_jours', type: 'int', nullable: true }) delaiJours: number | null;
}

@Entity('factures')
@Index(['clientId', 'statut'])
export class Facture {
  @PrimaryGeneratedColumn('uuid') id: string;
  /** Attribuée à l'émission (numérotation continue) */
  @Column({ type: 'varchar', length: 30, unique: true, nullable: true }) reference: string | null;
  @Column({ type: 'varchar', length: 7, default: 'FACTURE' }) type: TypeFacture;
  @Column({ type: 'varchar', length: 20, default: 'BROUILLON' }) statut: StatutFacture;

  @Column({ name: 'client_id', type: 'uuid' }) clientId: string;
  @ManyToOne(() => Client) @JoinColumn({ name: 'client_id' }) client: Client;

  @Column({ name: 'commande_id', type: 'uuid', nullable: true }) commandeId: string | null;
  @ManyToOne(() => CommandeClient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'commande_id' }) commande: CommandeClient;

  @Column({ name: 'facture_origine_id', type: 'uuid', nullable: true }) factureOrigineId: string | null;
  @ManyToOne(() => Facture, { nullable: true })
  @JoinColumn({ name: 'facture_origine_id' }) factureOrigine: Facture;

  @Column({ name: 'date_facture', type: 'date', nullable: true }) dateFacture: string | null;
  @Column({ name: 'date_echeance', type: 'date', nullable: true }) dateEcheance: string | null;
  @Column(dec(14, 2, 'montant_ht')) montantHt: number;
  @Column(dec(14, 2, 'montant_tva')) montantTva: number;
  @Column(dec(14, 2, 'montant_ttc')) montantTtc: number;
  @Column(dec(14, 2, 'montant_regle')) montantRegle: number;
  @Column({ type: 'text', nullable: true }) notes: string;
  @Column({ name: 'emise_par', type: 'uuid', nullable: true }) emisePar: string | null;
  @Column({ name: 'emise_le', type: 'timestamp', nullable: true }) emiseLe: Date | null;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;

  @OneToMany(() => LigneFacture, (l) => l.facture) lignes: LigneFacture[];
  @OneToMany(() => Reglement, (r) => r.facture) reglements: Reglement[];
}

@Entity('lignes_facture')
export class LigneFacture {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'facture_id', type: 'uuid' }) factureId: string;
  @ManyToOne(() => Facture, (f) => f.lignes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'facture_id' }) facture: Facture;
  @Column({ name: 'num_ligne', type: 'int' }) numLigne: number;
  @Column({ name: 'article_id', type: 'uuid', nullable: true }) articleId: string | null;
  @ManyToOne(() => Article, { nullable: true }) @JoinColumn({ name: 'article_id' }) article: Article;
  @Column({ type: 'varchar', length: 200 }) designation: string;
  @Column(dec(12, 3)) quantite: number;
  @Column(dec(14, 4, 'prix_unitaire')) prixUnitaire: number;
  @Column(dec(5, 2, 'remise_pct')) remisePct: number;
  @Column(dec(5, 2, 'taux_tva')) tauxTva: number;
  @Column(dec(14, 2, 'montant_ht')) montantHt: number;
  @Column({ name: 'ligne_bl_id', type: 'uuid', nullable: true }) ligneBlId: string | null;
  @ManyToOne(() => LigneBl, { nullable: true }) @JoinColumn({ name: 'ligne_bl_id' }) ligneBl: LigneBl;
  @Column({ name: 'ligne_commande_id', type: 'uuid', nullable: true }) ligneCommandeId: string | null;
  @ManyToOne(() => LigneCommandeClient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ligne_commande_id' }) ligneCommande: LigneCommandeClient;
}

@Entity('reglements')
export class Reglement {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'facture_id', type: 'uuid' }) factureId: string;
  @ManyToOne(() => Facture, (f) => f.reglements) @JoinColumn({ name: 'facture_id' }) facture: Facture;
  @Column({ name: 'date_reglement', type: 'date' }) dateReglement: string;
  @Column(dec(14, 2)) montant: number;
  @Column({ type: 'varchar', length: 10, default: 'VIREMENT' }) mode: ModeReglement;
  @Column({ type: 'varchar', length: 60, nullable: true }) reference: string | null;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
}
