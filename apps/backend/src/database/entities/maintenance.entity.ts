import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, ManyToOne, JoinColumn, Index,
} from 'typeorm';
import { Machine } from './ressource.entity';
import { ArretProduction } from './suivi-production.entity';
import { Utilisateur } from './expedition.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Maintenance (MCD : PLAN_MAINTENANCE, INTERVENTION_MAINTENANCE)
// ═══════════════════════════════════════════════════════════════════════════

export type TypeIntervention = 'PREVENTIVE' | 'CURATIVE';
export type StatutIntervention = 'PLANIFIEE' | 'EN_COURS' | 'TERMINEE' | 'ANNULEE';

@Entity('plans_maintenance')
export class PlanMaintenance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'machine_id' })
  machineId: string;

  @ManyToOne(() => Machine, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  @Column({ length: 150 })
  libelle: string;

  @Column({ name: 'frequence_jours', type: 'int' })
  frequenceJours: number;

  @Column({ name: 'derniere_execution', type: 'date', nullable: true })
  derniereExecution: Date;

  @Column({ name: 'prochaine_echeance', type: 'date', nullable: true })
  prochaineEcheance: Date;

  @Column({ default: true })
  actif: boolean;
}

@Entity('interventions_maintenance')
@Index(['machineId', 'statut'])
export class InterventionMaintenance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 30, unique: true })
  reference: string;

  @Column({ type: 'uuid', name: 'machine_id' })
  machineId: string;

  @ManyToOne(() => Machine)
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  @Column({ type: 'uuid', name: 'plan_id', nullable: true })
  planId: string;

  @ManyToOne(() => PlanMaintenance, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'plan_id' })
  plan: PlanMaintenance;

  @Column({ type: 'uuid', name: 'arret_id', nullable: true })
  arretId: string;

  @ManyToOne(() => ArretProduction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'arret_id' })
  arret: ArretProduction;

  @Column({ type: 'varchar', length: 10 })
  type: TypeIntervention;

  @Column({ name: 'date_planifiee', type: 'timestamp', nullable: true })
  datePlanifiee: Date;

  @Column({ name: 'date_debut', type: 'timestamp', nullable: true })
  dateDebut: Date;

  @Column({ name: 'date_fin', type: 'timestamp', nullable: true })
  dateFin: Date;

  @Column({ type: 'uuid', name: 'technicien_id', nullable: true })
  technicienId: string;

  @ManyToOne(() => Utilisateur, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'technicien_id' })
  technicien: Utilisateur;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  cout: number;

  @Column({ type: 'varchar', length: 10, default: 'PLANIFIEE' })
  statut: StatutIntervention;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
