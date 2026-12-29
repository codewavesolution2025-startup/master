import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

export type StatutCycleVirtuel = 'BROUILLON' | 'VALIDE' | 'EN_COURS' | 'TERMINE' | 'INTERROMPU';

@Entity('cycles_robot_virtuels')
@Index(['machineId', 'createdAt'])
export class CycleRobotVirtuel {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'machine_id', type: 'uuid' }) machineId: string;
  @Column({ name: 'operation_id', type: 'uuid', nullable: true }) operationId: string | null;
  @Column({ type: 'int' }) quantite: number;
  @Column({ name: 'secondes_piece', type: 'decimal', precision: 12, scale: 3 }) secondesPiece: number;
  @Column({ type: 'varchar', length: 15 }) statut: StatutCycleVirtuel;
  @Column({ name: 'etape_index', type: 'int', default: 0 }) etapeIndex: number;
  @Column({ name: 'pieces_terminees', type: 'int', default: 0 }) piecesTerminees: number;
  @Column({ type: 'jsonb' }) contexte: Record<string, any>;
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" }) journal: { action: string; utilisateurId: string; date: string }[];
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
}
