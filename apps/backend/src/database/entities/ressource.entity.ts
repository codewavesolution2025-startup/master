import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn,
  ManyToOne, OneToMany, JoinColumn, Index,
} from 'typeorm';
import { Site } from './site.entity';
import { PosteCharge } from './production.entity';
import { Utilisateur } from './expedition.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Ressources industrielles (MCD : ATELIER, TYPE_MACHINE, MACHINE,
// CALENDRIER_POSTE, CALENDRIER_EXCEPTION)
// Hiérarchie : Site → Atelier → PosteCharge → Machine
// ═══════════════════════════════════════════════════════════════════════════

export type EtatRessource = 'DISPONIBLE' | 'EN_PANNE' | 'MAINTENANCE' | 'HORS_SERVICE';

@Entity('ateliers')
export class Atelier {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 20, unique: true })
  code: string;

  @Column({ length: 100 })
  nom: string;

  @Column({ type: 'uuid', name: 'site_id' })
  siteId: string;

  @ManyToOne(() => Site)
  @JoinColumn({ name: 'site_id' })
  site: Site;

  @Column({ length: 30, nullable: true })
  type: string;

  @Column({ type: 'uuid', name: 'responsable_id', nullable: true })
  responsableId: string;

  @ManyToOne(() => Utilisateur, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'responsable_id' })
  responsable: Utilisateur;

  @Column({ default: true })
  actif: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => PosteCharge, (p) => p.atelier)
  postes: PosteCharge[];
}

@Entity('types_machine')
export class TypeMachine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 20, unique: true })
  code: string;

  @Column({ length: 80 })
  libelle: string;
}

@Entity('machines')
@Index(['posteChargeId'])
export class Machine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 20, unique: true })
  code: string;

  @Column({ length: 100 })
  nom: string;

  @Column({ type: 'uuid', name: 'type_machine_id' })
  typeMachineId: string;

  @ManyToOne(() => TypeMachine)
  @JoinColumn({ name: 'type_machine_id' })
  typeMachine: TypeMachine;

  @Column({ type: 'uuid', name: 'poste_charge_id', nullable: true })
  posteChargeId: string;

  @ManyToOne(() => PosteCharge, (p) => p.machines, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'poste_charge_id' })
  posteCharge: PosteCharge;

  @Column({ length: 50, nullable: true })
  marque: string;

  @Column({ length: 50, nullable: true })
  modele: string;

  @Column({ name: 'num_serie', length: 50, nullable: true })
  numSerie: string;

  @Column({ name: 'date_mise_service', type: 'date', nullable: true })
  dateMiseService: Date;

  @Column({ name: 'cout_horaire', type: 'decimal', precision: 10, scale: 4, default: 0 })
  coutHoraire: number;

  @Column({ type: 'varchar', length: 15, default: 'DISPONIBLE' })
  etat: EtatRessource;

  @Column({ default: true })
  actif: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

/** Horaires d'ouverture hebdomadaires d'un poste (1 = lundi … 7 = dimanche) */
@Entity('calendriers_poste')
@Index(['posteChargeId'])
export class CalendrierPoste {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'poste_charge_id' })
  posteChargeId: string;

  @ManyToOne(() => PosteCharge, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'poste_charge_id' })
  posteCharge: PosteCharge;

  @Column({ name: 'jour_semaine', type: 'smallint' })
  jourSemaine: number;

  @Column({ name: 'heure_debut', type: 'time' })
  heureDebut: string;

  @Column({ name: 'heure_fin', type: 'time' })
  heureFin: string;

  @Column({ default: true })
  actif: boolean;
}

/** Fermeture ponctuelle d'un site entier ou d'un poste (jours fériés, congés…) */
@Entity('fermetures')
export class Fermeture {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'site_id', nullable: true })
  siteId: string;

  @ManyToOne(() => Site, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'site_id' })
  site: Site;

  @Column({ type: 'uuid', name: 'poste_charge_id', nullable: true })
  posteChargeId: string;

  @ManyToOne(() => PosteCharge, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'poste_charge_id' })
  posteCharge: PosteCharge;

  @Column({ name: 'date_debut', type: 'timestamp' })
  dateDebut: Date;

  @Column({ name: 'date_fin', type: 'timestamp' })
  dateFin: Date;

  @Column({ length: 100, nullable: true })
  motif: string;
}
