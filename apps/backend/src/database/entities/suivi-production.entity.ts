import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, ManyToOne, OneToMany, JoinColumn, Index,
} from 'typeorm';
import { Article } from './article.entity';
import {
  Nomenclature, OrdreFabrication, OperationGamme, PosteCharge, Gamme,
} from './production.entity';
import { Machine } from './ressource.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Suivi de production (MCD : NOMENCLATURE versionnée, OF_OPERATION,
// MOTIF, ARRET_PRODUCTION)
// ═══════════════════════════════════════════════════════════════════════════

export type StatutVersionNomenclature = 'BROUILLON' | 'VALIDEE' | 'OBSOLETE';
export type TypeNomenclature = 'FABRICATION' | 'KIT' | 'SOUS_TRAITANCE';
export type PolitiqueConsommation = 'FLEXIBLE' | 'AVERTISSEMENT' | 'STRICT';
export type StatutOfOperation = 'A_FAIRE' | 'EN_COURS' | 'SUSPENDUE' | 'TERMINEE';
export type CategorieMotif = 'ARRET' | 'REBUT';

/**
 * En-tête versionné de nomenclature. Les lignes restent dans `nomenclatures`
 * (colonne version_id). Une seule version VALIDEE par article (index partiel SQL).
 */
@Entity('versions_nomenclature')
@Index(['articleId', 'version'], { unique: true })
export class VersionNomenclature {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'article_id' })
  articleId: string;

  @ManyToOne(() => Article)
  @JoinColumn({ name: 'article_id' })
  article: Article;

  @Column({ type: 'int', default: 1 })
  version: number;

  /** Quantité de l'article produite par les quantités des lignes */
  @Column({ name: 'quantite_base', type: 'decimal', precision: 14, scale: 6, default: 1 })
  quantiteBase: number;

  @Column({ type: 'varchar', length: 10, default: 'BROUILLON' })
  statut: StatutVersionNomenclature;

  @Column({ name: 'date_debut', type: 'date', nullable: true })
  dateDebut: Date;

  @Column({ name: 'date_fin', type: 'date', nullable: true })
  dateFin: Date;

  @Column({ type: 'text', nullable: true })
  commentaire: string;

  // ── Nomenclature « à la Odoo » : plusieurs actives par article ──────────
  @Column({ type: 'varchar', length: 40, nullable: true })
  reference: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  libelle: string | null;

  /** FABRICATION = fabriquer ce produit ; KIT = éclaté en ses composants ; SOUS_TRAITANCE */
  @Column({ type: 'varchar', length: 15, default: 'FABRICATION' })
  type: TypeNomenclature;

  /** Priorité : l'active de plus petite séquence est proposée par défaut */
  @Column({ type: 'int', default: 10 })
  sequence: number;

  @Column({ type: 'uuid', name: 'gamme_id', nullable: true })
  gammeId: string | null;

  @ManyToOne(() => Gamme, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'gamme_id' })
  gamme: Gamme;

  /** Écart entre consommation réelle et prévue : accepté, signalé ou bloqué */
  @Column({ type: 'varchar', length: 15, default: 'AVERTISSEMENT' })
  consommation: PolitiqueConsommation;

  /** Production possible quand tous les composants sont là, ou ceux de la 1re opération */
  @Column({ name: 'disponibilite_requise', type: 'varchar', length: 20, default: 'TOUS' })
  disponibiliteRequise: 'TOUS' | 'PREMIERE_OPERATION';

  @Column({ type: 'uuid', name: 'fournisseur_id', nullable: true })
  fournisseurId: string | null;

  @Column({ name: 'delai_jours', type: 'int', default: 0 })
  delaiJours: number;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => Nomenclature, (n) => n.version)
  lignes: Nomenclature[];
}

@Entity('motifs')
export class Motif {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 30, unique: true })
  code: string;

  @Column({ length: 100 })
  libelle: string;

  @Column({ type: 'varchar', length: 10 })
  categorie: CategorieMotif;

  @Column({ default: true })
  actif: boolean;
}

/** Opération d'un OF, copiée depuis la gamme par fn_lancer_of */
@Entity('of_operations')
@Index(['ofId', 'numeroOp'], { unique: true })
@Index(['posteChargeId', 'statut'])
export class OfOperation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'of_id' })
  ofId: string;

  @ManyToOne(() => OrdreFabrication, (o) => o.operations, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'of_id' })
  of: OrdreFabrication;

  @Column({ type: 'uuid', name: 'operation_gamme_id', nullable: true })
  operationGammeId: string;

  @ManyToOne(() => OperationGamme, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'operation_gamme_id' })
  operationGamme: OperationGamme;

  @Column({ name: 'numero_op', type: 'int' })
  numeroOp: number;

  @Column({ length: 150 })
  libelle: string;

  @Column({ type: 'uuid', name: 'poste_charge_id' })
  posteChargeId: string;

  @ManyToOne(() => PosteCharge)
  @JoinColumn({ name: 'poste_charge_id' })
  posteCharge: PosteCharge;

  @Column({ type: 'uuid', name: 'machine_id', nullable: true })
  machineId: string;

  @ManyToOne(() => Machine, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  @Column({ name: 'temps_prevu_min', type: 'decimal', precision: 10, scale: 2, default: 0 })
  tempsPrevuMin: number;

  @Column({ name: 'temps_reel_min', type: 'decimal', precision: 10, scale: 2, default: 0 })
  tempsReelMin: number;

  @Column({ name: 'qte_bonne', type: 'decimal', precision: 12, scale: 3, default: 0 })
  qteBonne: number;

  @Column({ name: 'qte_rebut', type: 'decimal', precision: 12, scale: 3, default: 0 })
  qteRebut: number;

  @Column({ name: 'date_debut_prevue', type: 'timestamp', nullable: true })
  dateDebutPrevue: Date;

  @Column({ name: 'date_fin_prevue', type: 'timestamp', nullable: true })
  dateFinPrevue: Date;

  @Column({ name: 'date_debut_reelle', type: 'timestamp', nullable: true })
  dateDebutReelle: Date;

  @Column({ name: 'date_fin_reelle', type: 'timestamp', nullable: true })
  dateFinReelle: Date;

  @Column({ type: 'varchar', length: 15, default: 'A_FAIRE' })
  statut: StatutOfOperation;

  /** Employé qui réalise l'opération (RH) */
  @Column({ type: 'uuid', name: 'operateur_id', nullable: true })
  operateurId: string | null;
}

/** Arrêt d'un poste ou d'une machine — base du calcul du TRS */
@Entity('arrets_production')
@Index(['posteChargeId', 'dateDebut'])
export class ArretProduction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'poste_charge_id' })
  posteChargeId: string;

  @ManyToOne(() => PosteCharge)
  @JoinColumn({ name: 'poste_charge_id' })
  posteCharge: PosteCharge;

  @Column({ type: 'uuid', name: 'machine_id', nullable: true })
  machineId: string;

  @ManyToOne(() => Machine, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  @Column({ type: 'uuid', name: 'of_id', nullable: true })
  ofId: string;

  @ManyToOne(() => OrdreFabrication, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'of_id' })
  of: OrdreFabrication;

  @Column({ type: 'uuid', name: 'motif_id' })
  motifId: string;

  @ManyToOne(() => Motif)
  @JoinColumn({ name: 'motif_id' })
  motif: Motif;

  @Column({ name: 'date_debut', type: 'timestamp' })
  dateDebut: Date;

  @Column({ name: 'date_fin', type: 'timestamp', nullable: true })
  dateFin: Date;

  // GENERATED ALWAYS AS côté PostgreSQL — lecture seule dans TypeORM
  @Column({ name: 'duree_min', type: 'decimal', precision: 10, scale: 2, insert: false, update: false })
  dureeMin: number;

  @Column({ type: 'text', nullable: true })
  commentaire: string;

  /** MANUEL = saisi par un opérateur ; AUTOMATE = détecté par la connexion machine */
  @Column({ type: 'varchar', length: 10, default: 'MANUEL' })
  source: 'MANUEL' | 'AUTOMATE';

  @Column({ name: 'code_alarme', type: 'varchar', length: 50, nullable: true })
  codeAlarme: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
