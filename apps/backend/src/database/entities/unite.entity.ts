import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, ManyToOne, JoinColumn, Index,
} from 'typeorm';

// ═══════════════════════════════════════════════════════════════════════════
// Référentiel des unités (MCD : UNITE, CONVERTIR)
// ═══════════════════════════════════════════════════════════════════════════

export type CategorieUnite =
  'QUANTITE' | 'MASSE' | 'LONGUEUR' | 'SURFACE' | 'VOLUME' | 'TEMPS' | 'AUTRE';

@Entity('unites')
export class Unite {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 10, unique: true })
  code: string;

  @Column({ length: 50 })
  libelle: string;

  @Column({ type: 'varchar', length: 20, default: 'QUANTITE' })
  categorie: CategorieUnite;

  @Column({ default: true })
  actif: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}

/** 1 unité source = coefficient × unité cible */
@Entity('conversions_unite')
@Index(['uniteSourceId', 'uniteCibleId'], { unique: true })
export class ConversionUnite {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'unite_source_id' })
  uniteSourceId: string;

  @ManyToOne(() => Unite, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'unite_source_id' })
  uniteSource: Unite;

  @Column({ type: 'uuid', name: 'unite_cible_id' })
  uniteCibleId: string;

  @ManyToOne(() => Unite, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'unite_cible_id' })
  uniteCible: Unite;

  @Column({ type: 'decimal', precision: 18, scale: 6 })
  coefficient: number;
}
