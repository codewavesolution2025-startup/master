import {
  Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { Article } from './article.entity';
import { Nomenclature, OperationGamme, OrdreFabrication } from './production.entity';
import { VersionNomenclature } from './suivi-production.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Fabrication « à la Odoo » : sous-produits de nomenclature, composants et
// sous-produits propres à chaque ordre de fabrication
// ═══════════════════════════════════════════════════════════════════════════

const dec = (name: string, precision = 14, scale = 4) => ({ name, type: 'decimal' as const, precision, scale });

@Entity('nomenclature_sous_produits')
@Index(['versionId'])
export class NomenclatureSousProduit {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'uuid', name: 'version_id' }) versionId: string;
  @ManyToOne(() => VersionNomenclature, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'version_id' }) version: VersionNomenclature;

  @Column({ type: 'uuid', name: 'article_id' }) articleId: string;
  @ManyToOne(() => Article) @JoinColumn({ name: 'article_id' }) article: Article;

  @Column({ type: 'decimal', precision: 14, scale: 6 }) quantite: number;

  @Column({ type: 'uuid', name: 'operation_id', nullable: true }) operationId: string | null;
  @ManyToOne(() => OperationGamme, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'operation_id' }) operation: OperationGamme;

  /** Part du coût de fabrication affectée au sous-produit */
  @Column(dec('part_cout_pct', 5, 2)) partCoutPct: number;
}

@Entity('of_composants')
@Index(['ofId'])
export class OfComposant {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'uuid', name: 'of_id' }) ofId: string;
  @ManyToOne(() => OrdreFabrication, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'of_id' }) of: OrdreFabrication;

  @Column({ type: 'uuid', name: 'article_id' }) articleId: string;
  @ManyToOne(() => Article) @JoinColumn({ name: 'article_id' }) article: Article;

  @Column({ type: 'uuid', name: 'ligne_nomenclature_id', nullable: true }) ligneNomenclatureId: string | null;
  @ManyToOne(() => Nomenclature, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'ligne_nomenclature_id' }) ligneNomenclature: Nomenclature;

  /** Opération de la gamme où le composant est consommé */
  @Column({ type: 'uuid', name: 'operation_gamme_id', nullable: true }) operationGammeId: string | null;
  @ManyToOne(() => OperationGamme, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'operation_gamme_id' }) operationGamme: OperationGamme;

  @Column({ type: 'int', default: 10 }) sequence: number;
  @Column(dec('qte_prevue')) qtePrevue: number;
  @Column(dec('qte_reservee')) qteReservee: number;
  @Column(dec('qte_consommee')) qteConsommee: number;
  @Column({ name: 'ajoute_manuellement', default: false }) ajouteManuellement: boolean;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
}

@Entity('of_sous_produits')
@Index(['ofId'])
export class OfSousProduit {
  @PrimaryGeneratedColumn('uuid') id: string;

  @Column({ type: 'uuid', name: 'of_id' }) ofId: string;
  @ManyToOne(() => OrdreFabrication, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'of_id' }) of: OrdreFabrication;

  @Column({ type: 'uuid', name: 'article_id' }) articleId: string;
  @ManyToOne(() => Article) @JoinColumn({ name: 'article_id' }) article: Article;

  @Column(dec('qte_prevue')) qtePrevue: number;
  @Column(dec('qte_produite')) qteProduite: number;
  @Column(dec('part_cout_pct', 5, 2)) partCoutPct: number;
}
