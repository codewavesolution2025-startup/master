import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn,
  ManyToOne, OneToMany, JoinColumn, Index, Relation,
} from 'typeorm';
import { ArticleType, NiveauControle } from './enums';
import { Site, Emplacement } from './site.entity';
import { Unite } from './unite.entity';

@Entity('familles_articles')
export class FamilleArticle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 10, unique: true })
  code: string;

  @Column({ length: 100 })
  nom: string;

  @Column({ type: 'enum', enum: ArticleType })
  type: ArticleType;

  // MCD : INCLURE — famille parente (hiérarchie)
  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string;

  @ManyToOne(() => FamilleArticle, (f) => f.enfants, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'parent_id' })
  parent: FamilleArticle;

  @OneToMany(() => FamilleArticle, (f) => f.parent)
  enfants: FamilleArticle[];

  @OneToMany(() => Article, (a) => a.famille)
  articles: Article[];
}

/** Couleur (plasturgie) : teinte, clarté pour l'ordre de passage, mélange-maître et dosage */
@Entity('couleurs')
export class Couleur {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 20, unique: true })
  code: string;

  @Column({ length: 60 })
  libelle: string;

  @Column({ name: 'code_ral', type: 'varchar', length: 20, nullable: true })
  codeRal: string | null;

  @Column({ length: 7, default: '#CCCCCC' })
  hex: string;

  /** 1 = naturel / très clair … 9 = noir */
  @Column({ type: 'smallint', default: 5 })
  clarte: number;

  @Column({ type: 'uuid', name: 'masterbatch_id', nullable: true })
  masterbatchId: string | null;

  @ManyToOne(() => Article, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'masterbatch_id' })
  masterbatch: Relation<Article>;

  /** Mélange-maître en % de la matière à colorer */
  @Column({ name: 'dosage_pct', type: 'decimal', precision: 6, scale: 3, default: 0 })
  dosagePct: number;

  @Column({ default: true })
  actif: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

@Entity('articles')
@Index(['reference'], { unique: true })
@Index(['type'])
@Index(['actif'])
export class Article {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 50, unique: true })
  reference: string;

  @Column({ length: 200 })
  designation: string;

  @Column({ name: 'designation_longue', type: 'text', nullable: true })
  designationLongue: string;

  @Column({ type: 'enum', enum: ArticleType })
  type: ArticleType;

  @Column({ name: 'famille_id', nullable: true })
  familleId: string;

  @ManyToOne(() => FamilleArticle, (f) => f.articles, { nullable: true })
  @JoinColumn({ name: 'famille_id' })
  famille: FamilleArticle;

  @Column({ name: 'unite_mesure', length: 10 })
  uniteMesure: string;

  // MCD : EXPRIMER — unité de stock issue du référentiel (unite_mesure conservé pour compatibilité)
  @Column({ type: 'uuid', name: 'unite_id', nullable: true })
  uniteId: string;

  @ManyToOne(() => Unite, { nullable: true })
  @JoinColumn({ name: 'unite_id' })
  unite: Unite;

  // ── Seuils de stock ─────────────────────────────────────────────────────
  @Column({ name: 'stock_mini', type: 'decimal', precision: 12, scale: 3, default: 0 })
  stockMini: number;

  @Column({ name: 'stock_maxi', type: 'decimal', precision: 12, scale: 3, nullable: true })
  stockMaxi: number;

  @Column({ name: 'stock_securite', type: 'decimal', precision: 12, scale: 3, default: 0 })
  stockSecurite: number;

  // ── Réapprovisionnement ─────────────────────────────────────────────────
  @Column({ name: 'delai_reappro_jours', type: 'int', default: 0 })
  delaiReapproJours: number;

  @Column({ name: 'lot_min_commande', type: 'decimal', precision: 12, scale: 3, default: 1 })
  lotMinCommande: number;

  @Column({ name: 'multiple_commande', type: 'decimal', precision: 12, scale: 3, default: 1 })
  multipleCommande: number;

  // ── Prix ─────────────────────────────────────────────────────────────────
  @Column({ name: 'prix_achat_std', type: 'decimal', precision: 14, scale: 4, default: 0 })
  prixAchatStd: number;

  @Column({ name: 'prix_cession_std', type: 'decimal', precision: 14, scale: 4, default: 0 })
  prixCessionStd: number;

  /** Prix de vente de base HT (tarif catalogue) */
  @Column({ name: 'prix_vente', type: 'decimal', precision: 14, scale: 4, default: 0 })
  prixVente: number;

  @Column({ length: 3, default: 'EUR' })
  devise: string;

  @Column({ name: 'taux_tva', type: 'decimal', precision: 5, scale: 2, default: 20 })
  tauxTva: number;

  /** Coût unitaire moyen pondéré */
  @Column({ type: 'decimal', precision: 14, scale: 4, default: 0 })
  cump: number;

  @Column({ name: 'code_barre', length: 50, nullable: true })
  codeBarre: string;

  @Column({ name: 'photo_url', type: 'text', nullable: true })
  photoUrl: string;

  // ── Traçabilité ──────────────────────────────────────────────────────────
  @Column({ name: 'gestion_par_lot', default: false })
  gestionParLot: boolean;

  @Column({ name: 'gestion_par_serie', default: false })
  gestionParSerie: boolean;

  @Column({ name: 'duree_vie_jours', type: 'int', nullable: true })
  dureeVieJours: number;

  // ── Caractéristiques physiques ───────────────────────────────────────────
  @Column({ name: 'poids_unitaire_kg', type: 'decimal', precision: 10, scale: 4, nullable: true })
  poidsUnitaireKg: number;

  @Column({ name: 'code_douanier', length: 10, nullable: true })
  codeDouanier: string;

  @Column({ name: 'tolerance_reception', type: 'decimal', precision: 5, scale: 2, default: 5.00 })
  toleranceReception: number;

  // ── Relations ────────────────────────────────────────────────────────────
  @Column({ name: 'fournisseur_princ_id', nullable: true })
  fournisseurPrincId: string;

  @Column({ name: 'emplacement_defaut_id', nullable: true })
  emplacementDefautId: string;

  @ManyToOne(() => Emplacement, { nullable: true })
  @JoinColumn({ name: 'emplacement_defaut_id' })
  emplacementDefaut: Emplacement;

  // ── Qualité ──────────────────────────────────────────────────────────────
  @Column({
    name: 'niveau_controle',
    type: 'enum',
    enum: NiveauControle,
    default: NiveauControle.NORMAL,
  })
  niveauControle: NiveauControle;

  // ── Rôle : vendu, acheté, fabriqué (proposés selon le type) ─────────────
  /** Peut être vendu (devis, commandes, factures) — par défaut : produits finis */
  @Column({ nullable: true })
  vendable: boolean;

  /** Peut être acheté — par défaut : matières, emballages, consommables */
  @Column({ nullable: true })
  achetable: boolean;

  /** Fabriqué par un OF — par défaut : produits finis et semi-finis */
  @Column({ nullable: true })
  fabrique: boolean;

  // ── Variantes (couleurs) ─────────────────────────────────────────────────
  /** Modèle dont cet article est une variante (ex. Seau 10 L → Seau 10 L Rouge) */
  @Column({ type: 'uuid', name: 'modele_id', nullable: true })
  modeleId: string | null;

  @ManyToOne(() => Article, { nullable: true })
  @JoinColumn({ name: 'modele_id' })
  modele: Relation<Article>;

  @Column({ type: 'uuid', name: 'couleur_id', nullable: true })
  couleurId: string | null;

  @ManyToOne(() => Couleur, { nullable: true })
  @JoinColumn({ name: 'couleur_id' })
  couleur: Couleur;

  // ── Statut ───────────────────────────────────────────────────────────────
  @Column({ default: true })
  actif: boolean;

  @Column({ default: false })
  obsolete: boolean;

  @Column({ name: 'date_obsolescence', type: 'date', nullable: true })
  dateObsolescence: Date;

  // ── Audit ────────────────────────────────────────────────────────────────
  @Column({ name: 'created_by', nullable: true })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
