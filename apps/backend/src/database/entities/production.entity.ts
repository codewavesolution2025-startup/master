import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn,
  ManyToOne, OneToMany, JoinColumn, Index,
} from 'typeorm';
import { Article } from './article.entity';
import { Site } from './site.entity';
import { Lot, MouvementStock } from './stock.entity';
import { StatutOF } from './enums';
import { Fournisseur } from './fournisseur.entity';
import { LigneCommandeClient } from './expedition.entity';
import { Atelier, Machine, EtatRessource } from './ressource.entity';
import { VersionNomenclature, OfOperation, Motif } from './suivi-production.entity';

@Entity('postes_charge')
export class PosteCharge {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 20, unique: true })
  code: string;

  @Column({ length: 100 })
  libelle: string;

  @Column({ length: 20, nullable: true })
  type: string;

  @Column({ name: 'site_id' })
  siteId: string;

  @ManyToOne(() => Site)
  @JoinColumn({ name: 'site_id' })
  site: Site;

  @Column({ name: 'capacite_h_jour', type: 'decimal', precision: 6, scale: 2, default: 8 })
  capaciteHJour: number;

  @Column({ name: 'cout_horaire', type: 'decimal', precision: 10, scale: 4, default: 0 })
  coutHoraire: number;

  @Column({ name: 'taux_rendement', type: 'decimal', precision: 5, scale: 2, default: 85 })
  tauxRendement: number;

  @Column({ default: true })
  actif: boolean;

  // MCD : REGROUPER — atelier de rattachement
  @Column({ type: 'uuid', name: 'atelier_id', nullable: true })
  atelierId: string;

  @ManyToOne(() => Atelier, (a) => a.postes, { nullable: true })
  @JoinColumn({ name: 'atelier_id' })
  atelier: Atelier;

  @Column({ type: 'varchar', length: 15, default: 'DISPONIBLE' })
  etat: EtatRessource;

  /** Plasturgie : temps de changement de couleur (vers plus foncé) */
  @Column({ name: 'temps_changement_teinte_min', type: 'decimal', precision: 8, scale: 2, default: 0 })
  tempsChangementTeinteMin: number;

  /** Plasturgie : matière purgée à chaque changement de couleur (vers plus foncé) */
  @Column({ name: 'purge_kg', type: 'decimal', precision: 10, scale: 3, default: 0 })
  purgeKg: number;

  @OneToMany(() => Machine, (m) => m.posteCharge)
  machines: Machine[];
}

@Entity('gammes')
@Index(['articleId', 'version'], { unique: true })
export class Gamme {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_id' })
  articleId: string;

  @ManyToOne(() => Article)
  @JoinColumn({ name: 'article_id' })
  article: Article;

  @Column({ length: 30 })
  code: string;

  @Column({ length: 10, default: '1.0' })
  version: string;

  @Column({ length: 20, default: 'ACTIF' })
  statut: string;

  @Column({ name: 'date_applic', type: 'date', default: () => 'CURRENT_DATE' })
  dateApplic: Date;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @OneToMany(() => OperationGamme, (o) => o.gamme)
  operations: OperationGamme[];
}

@Entity('operations_gamme')
@Index(['gammeId', 'numeroOp'], { unique: true })
export class OperationGamme {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'gamme_id' })
  gammeId: string;

  @ManyToOne(() => Gamme, (g) => g.operations, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'gamme_id' })
  gamme: Gamme;

  @Column({ name: 'numero_op', type: 'int' })
  numeroOp: number;

  @Column({ length: 150 })
  libelle: string;

  @Column({ name: 'poste_charge_id' })
  posteChargeId: string;

  @ManyToOne(() => PosteCharge)
  @JoinColumn({ name: 'poste_charge_id' })
  posteCharge: PosteCharge;

  @Column({ name: 'temps_preparation', type: 'decimal', precision: 8, scale: 2, default: 0 })
  tempsPreparation: number;

  @Column({ name: 'temps_unitaire', type: 'decimal', precision: 8, scale: 4, default: 0 })
  tempsUnitaire: number;

  @Column({ name: 'temps_nettoyage', type: 'decimal', precision: 8, scale: 2, default: 0 })
  tempsNettoyage: number;

  @Column({ name: 'nb_operateurs', type: 'int', default: 1 })
  nbOperateurs: number;

  @Column({ name: 'point_de_controle', default: false })
  pointDeControle: boolean;

  @Column({ name: 'document_url', type: 'text', nullable: true })
  documentUrl: string;

  // Tableau d'entiers (numéros des opérations antérieures)
  @Column({ type: 'int', array: true, nullable: true })
  predecesseurs: number[];

  // MCD : UTILISER — machine facultative
  @Column({ type: 'uuid', name: 'machine_id', nullable: true })
  machineId: string;

  @ManyToOne(() => Machine, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  // MCD : SOUS_TRAITER
  @Column({ name: 'sous_traitee', default: false })
  sousTraitee: boolean;

  @Column({ type: 'uuid', name: 'fournisseur_id', nullable: true })
  fournisseurId: string;

  @ManyToOne(() => Fournisseur, { nullable: true })
  @JoinColumn({ name: 'fournisseur_id' })
  fournisseur: Fournisseur;

  /** Fiche d'instructions affichée à l'opérateur */
  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  /** MANUEL = temps saisis ; CALCULE = moyenne des derniers OF réalisés */
  @Column({ name: 'mode_duree', type: 'varchar', length: 10, default: 'MANUEL' })
  modeDuree: 'MANUEL' | 'CALCULE';

  @Column({ name: 'nb_of_calcul', type: 'int', default: 10 })
  nbOfCalcul: number;
}

@Entity('nomenclatures')
@Index(['articleParent'])
@Index(['composantId'])
export class Nomenclature {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_parent' })
  articleParent: string;

  @ManyToOne(() => Article)
  @JoinColumn({ name: 'article_parent' })
  parent: Article;

  @Column({ name: 'composant_id' })
  composantId: string;

  @ManyToOne(() => Article)
  @JoinColumn({ name: 'composant_id' })
  composant: Article;

  @Column({ type: 'decimal', precision: 14, scale: 6 })
  quantite: number;

  @Column({ length: 10, nullable: true })
  unite: string;

  @Column({ type: 'int', default: 1 })
  niveau: number;

  @Column({ name: 'type_lien', length: 20, default: 'FIXE' })
  typeLien: string;

  @Column({ name: 'taux_perte_pct', type: 'decimal', precision: 5, scale: 2, default: 0 })
  tauxPertePct: number;

  // GENERATED ALWAYS AS côté PostgreSQL
  @Column({ name: 'qte_avec_perte', type: 'decimal', precision: 14, scale: 6, insert: false, update: false })
  qteAvecPerte: number;

  @Column({ name: 'operation_id', nullable: true })
  operationId: string;

  @ManyToOne(() => OperationGamme, { nullable: true })
  @JoinColumn({ name: 'operation_id' })
  operation: OperationGamme;

  /** Matière à colorer : le mélange-maître de la couleur produite est ajouté à l'OF */
  @Column({ name: 'a_colorer', default: false })
  aColorer: boolean;

  @Column({ name: 'substitut_id', nullable: true })
  substitutId: string;

  @ManyToOne(() => Article, { nullable: true })
  @JoinColumn({ name: 'substitut_id' })
  substitut: Article;

  @Column({ name: 'date_debut', type: 'date', default: () => 'CURRENT_DATE' })
  dateDebut: Date;

  @Column({ name: 'date_fin', type: 'date', nullable: true })
  dateFin: Date;

  @Column({ default: true })
  actif: boolean;

  // MCD : COMPOSER — ligne rattachée à une version de nomenclature
  @Column({ type: 'uuid', name: 'version_id', nullable: true })
  versionId: string;

  @ManyToOne(() => VersionNomenclature, (v) => v.lignes, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'version_id' })
  version: VersionNomenclature;

  /** Ordre d'affichage dans la nomenclature */
  @Column({ type: 'int', default: 10 })
  sequence: number;
}

@Entity('ordres_fabrication')
@Index(['statut', 'dateDebutPrevue'])
@Index(['articleId', 'statut'])
export class OrdreFabrication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 30, unique: true })
  reference: string;

  @Column({ name: 'article_id' })
  articleId: string;

  @ManyToOne(() => Article)
  @JoinColumn({ name: 'article_id' })
  article: Article;

  @Column({ name: 'gamme_id', nullable: true })
  gammeId: string;

  @ManyToOne(() => Gamme, { nullable: true })
  @JoinColumn({ name: 'gamme_id' })
  gamme: Gamme;

  @Column({ name: 'site_id' })
  siteId: string;

  @ManyToOne(() => Site)
  @JoinColumn({ name: 'site_id' })
  site: Site;

  @Column({ type: 'enum', enum: StatutOF, default: StatutOF.PLANIFIE })
  statut: StatutOF;

  // ── Quantités ────────────────────────────────────────────────────────────
  @Column({ name: 'quantite_prevue', type: 'decimal', precision: 12, scale: 3 })
  quantitePrevue: number;

  @Column({ name: 'quantite_lancee', type: 'decimal', precision: 12, scale: 3, default: 0 })
  quantiteLancee: number;

  @Column({ name: 'quantite_produite', type: 'decimal', precision: 12, scale: 3, default: 0 })
  quantiteProduite: number;

  @Column({ name: 'quantite_rebut', type: 'decimal', precision: 12, scale: 3, default: 0 })
  quantiteRebut: number;

  // ── Dates ────────────────────────────────────────────────────────────────
  @Column({ name: 'date_debut_prevue', type: 'date', nullable: true })
  dateDebutPrevue: Date;

  @Column({ name: 'date_fin_prevue', type: 'date', nullable: true })
  dateFinPrevue: Date;

  @Column({ name: 'date_debut_reelle', nullable: true })
  dateDebutReelle: Date;

  @Column({ name: 'date_fin_reelle', nullable: true })
  dateFinReelle: Date;

  @Column({ name: 'lot_pf_id', nullable: true })
  lotPfId: string;

  @ManyToOne(() => Lot, { nullable: true })
  @JoinColumn({ name: 'lot_pf_id' })
  lotPf: Lot;

  @Column({ name: 'commande_client_id', nullable: true })
  commandeClientId: string;

  // MCD : RÉPONDRE — ligne de commande client à l'origine du besoin
  @Column({ type: 'uuid', name: 'ligne_commande_client_id', nullable: true })
  ligneCommandeClientId: string;

  @ManyToOne(() => LigneCommandeClient, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ligne_commande_client_id' })
  ligneCommandeClient: LigneCommandeClient;

  // MCD : APPLIQUER — version de nomenclature figée au lancement
  @Column({ type: 'uuid', name: 'nomenclature_version_id', nullable: true })
  nomenclatureVersionId: string;

  @ManyToOne(() => VersionNomenclature, { nullable: true })
  @JoinColumn({ name: 'nomenclature_version_id' })
  nomenclatureVersion: VersionNomenclature;

  /** 1 = urgente … 5 = basse */
  @Column({ type: 'smallint', default: 3 })
  priorite: number;

  /** Reliquat : OF d'origine dont celui-ci reprend la quantité restante */
  @Column({ type: 'uuid', name: 'of_origine_id', nullable: true })
  ofOrigineId: string | null;

  /** Politique de consommation copiée de la nomenclature */
  @Column({ type: 'varchar', length: 15, default: 'AVERTISSEMENT' })
  consommation: string;

  /** Responsable de l'OF (employé) */
  @Column({ type: 'uuid', name: 'responsable_id', nullable: true })
  responsableId: string | null;

  /** OF du produit dans lequel ce semi-fini est consommé */
  @Column({ type: 'uuid', name: 'of_parent_id', nullable: true })
  ofParentId: string | null;

  /** Rang de passage sur la presse (ordonnancement des couleurs) */
  @Column({ type: 'int', name: 'ordre_passage', nullable: true })
  ordrePassage: number | null;

  // ── Coûts ────────────────────────────────────────────────────────────────
  @Column({ name: 'cout_mp_theorique', type: 'decimal', precision: 14, scale: 2, default: 0 })
  coutMpTheorique: number;

  @Column({ name: 'cout_mp_reel', type: 'decimal', precision: 14, scale: 2, default: 0 })
  coutMpReel: number;

  @Column({ name: 'cout_mo_theorique', type: 'decimal', precision: 14, scale: 2, default: 0 })
  coutMoTheorique: number;

  @Column({ name: 'cout_mo_reel', type: 'decimal', precision: 14, scale: 2, default: 0 })
  coutMoReel: number;

  @Column({ name: 'motif_suspension', type: 'text', nullable: true })
  motifSuspension: string;

  @Column({ name: 'created_by' })
  createdBy: string;

  @Column({ name: 'valide_par', nullable: true })
  validePar: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => DeclarationProduction, (d) => d.of)
  declarations: DeclarationProduction[];

  @OneToMany(() => ConsommationMp, (c) => c.of)
  consommations: ConsommationMp[];

  // MCD : DÉCOMPOSER — opérations créées par fn_lancer_of
  @OneToMany(() => OfOperation, (o) => o.of)
  operations: OfOperation[];
}

@Entity('declarations_production')
export class DeclarationProduction {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'of_id' })
  ofId: string;

  @ManyToOne(() => OrdreFabrication, (o) => o.declarations)
  @JoinColumn({ name: 'of_id' })
  of: OrdreFabrication;

  @Column({ name: 'operation_id' })
  operationId: string;

  @ManyToOne(() => OperationGamme)
  @JoinColumn({ name: 'operation_id' })
  operation: OperationGamme;

  @Column({ name: 'date_declaration', default: () => 'NOW()' })
  dateDeclaration: Date;

  @Column({ name: 'operateur_id' })
  operateurId: string;

  @Column({ name: 'quantite_produite', type: 'decimal', precision: 12, scale: 3, default: 0 })
  quantiteProduite: number;

  @Column({ name: 'quantite_rebut', type: 'decimal', precision: 12, scale: 3, default: 0 })
  quantiteRebut: number;

  @Column({ name: 'code_motif_rebut', length: 30, nullable: true })
  codeMotifRebut: string;

  @Column({ name: 'temps_preparation', type: 'decimal', precision: 8, scale: 2, default: 0 })
  tempsPreparation: number;

  @Column({ name: 'temps_production', type: 'decimal', precision: 8, scale: 2, default: 0 })
  tempsProduction: number;

  @Column({ type: 'text', nullable: true })
  commentaire: string;

  // MCD : RENSEIGNER — opération d'OF déclarée
  @Column({ type: 'uuid', name: 'of_operation_id', nullable: true })
  ofOperationId: string;

  @ManyToOne(() => OfOperation, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'of_operation_id' })
  ofOperation: OfOperation;

  // MCD : JUSTIFIER — remplace progressivement code_motif_rebut
  @Column({ type: 'uuid', name: 'motif_rebut_id', nullable: true })
  motifRebutId: string;

  @ManyToOne(() => Motif, { nullable: true })
  @JoinColumn({ name: 'motif_rebut_id' })
  motifRebut: Motif;

  // MCD : GÉNÉRER — lot produit
  @Column({ type: 'uuid', name: 'lot_produit_id', nullable: true })
  lotProduitId: string;

  @ManyToOne(() => Lot, { nullable: true })
  @JoinColumn({ name: 'lot_produit_id' })
  lotProduit: Lot;
}

@Entity('consommations_mp')
export class ConsommationMp {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'of_id' })
  ofId: string;

  @ManyToOne(() => OrdreFabrication, (o) => o.consommations)
  @JoinColumn({ name: 'of_id' })
  of: OrdreFabrication;

  @Column({ name: 'article_id' })
  articleId: string;

  @ManyToOne(() => Article)
  @JoinColumn({ name: 'article_id' })
  article: Article;

  @Column({ name: 'lot_id', nullable: true })
  lotId: string;

  @ManyToOne(() => Lot, { nullable: true })
  @JoinColumn({ name: 'lot_id' })
  lot: Lot;

  @Column({ name: 'qte_theorique', type: 'decimal', precision: 12, scale: 3 })
  qteTheorique: number;

  @Column({ name: 'qte_reelle', type: 'decimal', precision: 12, scale: 3, default: 0 })
  qteReelle: number;

  // GENERATED ALWAYS AS côté PostgreSQL
  @Column({ name: 'ecart_qte', type: 'decimal', precision: 12, scale: 3, insert: false, update: false })
  ecartQte: number;

  @Column({ name: 'mouvement_id', nullable: true })
  mouvementId: string;

  @ManyToOne(() => MouvementStock, { nullable: true })
  @JoinColumn({ name: 'mouvement_id' })
  mouvement: MouvementStock;

  @Column({ type: 'uuid', name: 'of_composant_id', nullable: true })
  ofComposantId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
