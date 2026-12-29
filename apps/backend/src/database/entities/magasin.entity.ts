import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn,
  ManyToOne, OneToMany, JoinColumn, Index,
} from 'typeorm';
import { Site, Emplacement } from './site.entity';
import { Atelier } from './ressource.entity';
import { Utilisateur } from './expedition.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Magasins et sous-magasins : Site → Magasin → Sous-magasin… → Emplacement
// ═══════════════════════════════════════════════════════════════════════════

export type TypeMagasin =
  'MP' | 'PF' | 'EN_COURS' | 'QUARANTAINE' | 'BORD_DE_LIGNE' | 'REBUT' | 'EXPEDITION' | 'RECEPTION' | 'AUTRE';

export const TYPES_MAGASIN: TypeMagasin[] =
  ['MP', 'PF', 'EN_COURS', 'QUARANTAINE', 'BORD_DE_LIGNE', 'REBUT', 'EXPEDITION', 'RECEPTION', 'AUTRE'];

@Entity('magasins')
@Index(['siteId'])
@Index(['parentId'])
export class Magasin {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 30, unique: true })
  code: string;

  @Column({ length: 100 })
  nom: string;

  @Column({ type: 'uuid', name: 'site_id' })
  siteId: string;

  @ManyToOne(() => Site)
  @JoinColumn({ name: 'site_id' })
  site: Site;

  /** Magasin parent : null = magasin de premier niveau, sinon sous-magasin */
  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

  @ManyToOne(() => Magasin, (m) => m.enfants, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'parent_id' })
  parent: Magasin;

  @OneToMany(() => Magasin, (m) => m.parent)
  enfants: Magasin[];

  @Column({ type: 'varchar', length: 20, default: 'AUTRE' })
  type: TypeMagasin;

  /** Atelier desservi (magasin bord de ligne) */
  @Column({ type: 'uuid', name: 'atelier_id', nullable: true })
  atelierId: string | null;

  @ManyToOne(() => Atelier, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'atelier_id' })
  atelier: Atelier;

  @Column({ type: 'uuid', name: 'responsable_id', nullable: true })
  responsableId: string | null;

  @ManyToOne(() => Utilisateur, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'responsable_id' })
  responsable: Utilisateur;

  @Column({ default: true })
  actif: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => Emplacement, (e) => e.magasin)
  emplacements: Emplacement[];
}
