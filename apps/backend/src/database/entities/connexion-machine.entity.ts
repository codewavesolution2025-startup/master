import {
  Entity, PrimaryGeneratedColumn, Column,
  CreateDateColumn, UpdateDateColumn, ManyToOne, OneToOne, JoinColumn, Index,
} from 'typeorm';
import { Machine } from './ressource.entity';

// ═══════════════════════════════════════════════════════════════════════════
// Connexion des machines / automates (IIoT)
// ═══════════════════════════════════════════════════════════════════════════

export const PROTOCOLES_MACHINE = ['SIMULATEUR', 'HTTP', 'MQTT', 'OPC_UA', 'MODBUS_TCP'] as const;
export type ProtocoleMachine = typeof PROTOCOLES_MACHINE[number];

export const ETATS_AUTOMATE = ['MARCHE', 'ARRET', 'DEFAUT', 'INCONNU'] as const;
export type EtatAutomate = typeof ETATS_AUTOMATE[number];

export type TypeEvenementMachine = 'ETAT' | 'COMPTAGE' | 'ALARME' | 'CONNEXION';

@Entity('connexions_machine')
export class ConnexionMachine {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'machine_id', unique: true })
  machineId: string;

  @OneToOne(() => Machine, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  @Column({ type: 'varchar', length: 15, default: 'SIMULATEUR' })
  protocole: ProtocoleMachine;

  /** opc.tcp://…, mqtt://…, 192.168.1.20:502 … (informatif, utilisé par la passerelle) */
  @Column({ type: 'varchar', length: 255, nullable: true })
  adresse: string | null;

  /** Correspondance des variables automate (nœuds OPC UA, topics MQTT, registres Modbus) */
  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  configuration: Record<string, any>;

  /** Jeton d'authentification de la passerelle (en-tête X-Machine-Token) — jamais renvoyé en liste */
  @Column({ type: 'varchar', length: 64, unique: true, select: false })
  jeton: string;

  /** Pièces par heure à vitesse nominale */
  @Column({ name: 'cadence_nominale', type: 'decimal', precision: 10, scale: 2, default: 60 })
  cadenceNominale: number;

  @Column({ default: true })
  actif: boolean;

  @Column({ name: 'etat_courant', type: 'varchar', length: 10, default: 'INCONNU' })
  etatCourant: EtatAutomate;

  @Column({ type: 'timestamp', nullable: true })
  depuis: Date | null;

  @Column({ name: 'alarme_courante', type: 'varchar', length: 50, nullable: true })
  alarmeCourante: string | null;

  @Column({ name: 'compteur_bonnes', type: 'decimal', precision: 14, scale: 3, default: 0 })
  compteurBonnes: number;

  @Column({ name: 'compteur_rebuts', type: 'decimal', precision: 14, scale: 3, default: 0 })
  compteurRebuts: number;

  @Column({ name: 'derniere_communication', type: 'timestamp', nullable: true })
  derniereCommunication: Date | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}

@Entity('evenements_machine')
@Index(['machineId', 'horodatage'])
export class EvenementMachine {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ type: 'uuid', name: 'machine_id' })
  machineId: string;

  @ManyToOne(() => Machine, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'machine_id' })
  machine: Machine;

  @Column({ type: 'timestamp' })
  horodatage: Date;

  @Column({ type: 'varchar', length: 10 })
  type: TypeEvenementMachine;

  @Column({ type: 'varchar', length: 10, nullable: true })
  etat: EtatAutomate | null;

  @Column({ name: 'code_alarme', type: 'varchar', length: 50, nullable: true })
  codeAlarme: string | null;

  @Column({ name: 'quantite_bonne', type: 'decimal', precision: 12, scale: 3, nullable: true })
  quantiteBonne: number | null;

  @Column({ name: 'quantite_rebut', type: 'decimal', precision: 12, scale: 3, nullable: true })
  quantiteRebut: number | null;

  @Column({ type: 'jsonb', nullable: true })
  donnees: Record<string, any> | null;

  /** Heure de réception côté ERP (écrite par Node, même fuseau que les autres dates) */
  @Column({ name: 'recu_le', type: 'timestamp' })
  recuLe: Date;
}
