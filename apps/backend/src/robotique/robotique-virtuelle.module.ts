import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, Module, NotFoundException, Post, Param } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { CurrentUser, JwtUser, Roles } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { CycleRobotVirtuel } from '../database/entities/cycle-robot-virtuel.entity';
import { IsUuid, IdPgPipe } from '../common/validators/is-uuid';
import { ProductionInsightsService } from '../ai/production-insights.service';
import { AiModule } from '../ai/ai.module';
import { ActionCycle, avancerCycle, ETAPES_ROBOT } from './cycle-virtuel';

class CreerCycleDto {
  @IsUuid() machineId: string;
  @IsOptional() @IsUuid() operationId?: string;
  @IsInt() @Min(1) @Max(100) quantite: number;
}
class ActionCycleDto {
  @IsIn(['VALIDER', 'DEMARRER', 'ETAPE_SUIVANTE', 'INTERROMPRE']) action: ActionCycle;
}

@Injectable()
export class RobotiqueVirtuelleService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly insights: ProductionInsightsService) {}

  private async machine(em: EntityManager, user: JwtUser, id: string) {
    if (!user.siteId && user.role !== UserRole.ADMIN) throw new NotFoundException('Aucun site autorisé');
    const [m] = await em.query(`SELECT m.id, m.code, m.nom, m.poste_charge_id, p.site_id,
      c.protocole, c.actif, c.etat_courant, c.alarme_courante, c.derniere_communication, c.cadence_nominale
      FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id
      JOIN connexions_machine c ON c.machine_id=m.id
      WHERE m.id=$1 AND ($2::uuid IS NULL OR p.site_id=$2)`, [id, user.siteId]);
    if (!m || m.protocole !== 'SIMULATEUR' || !m.actif) throw new NotFoundException('Cellule virtuelle active introuvable');
    return m;
  }

  private async operation(em: EntityManager, m: any, id?: string | null) {
    if (!id) return null;
    const [o] = await em.query(`SELECT o.id, o.libelle, o.numero_op, o.qte_bonne, f.reference, f.quantite_prevue
      FROM of_operations o JOIN ordres_fabrication f ON f.id=o.of_id
      WHERE o.id=$1 AND f.site_id=$2 AND f.statut IN ('LANCE','EN_COURS') AND o.statut IN ('A_FAIRE','EN_COURS')
        AND (o.machine_id=$3 OR (o.machine_id IS NULL AND o.poste_charge_id=$4))`, [id, m.site_id, m.id, m.poste_charge_id]);
    if (!o) throw new ConflictException('Opération indisponible pour cette cellule');
    return { ...o, reste: Math.max(0, Math.floor(Number(o.quantite_prevue) - Number(o.qte_bonne))) };
  }

  async catalogue(user: JwtUser) {
    const maintenance = await this.insights.maintenance(user);
    const machines = await this.db.query(`SELECT m.id, m.code, m.nom, m.poste_charge_id, c.cadence_nominale, c.etat_courant
      FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id JOIN connexions_machine c ON c.machine_id=m.id
      WHERE c.protocole='SIMULATEUR' AND c.actif AND ($1::uuid IS NULL OR p.site_id=$1) ORDER BY m.code`, [user.siteId]);
    const operations = await this.db.query(`SELECT o.id, o.machine_id, o.poste_charge_id, o.libelle, o.numero_op,
      f.reference, f.quantite_prevue, o.qte_bonne FROM of_operations o JOIN ordres_fabrication f ON f.id=o.of_id
      WHERE f.statut IN ('LANCE','EN_COURS') AND o.statut IN ('A_FAIRE','EN_COURS')
        AND ($1::uuid IS NULL OR f.site_id=$1) ORDER BY f.priorite, f.date_fin_prevue NULLS LAST LIMIT 200`, [user.siteId]);
    return { etapes: ETAPES_ROBOT, machines: machines.map((m: any) => {
      const prioriteMaintenance = maintenance.machines.find(x => x.machineId === m.id)?.priorite || 'DONNEES_INSUFFISANTES';
      return { ...m, cadence_nominale: Number(m.cadence_nominale), prioriteMaintenance,
        lotConseille: prioriteMaintenance === 'SUIVI' ? 20 : 5,
        motifConseil: prioriteMaintenance === 'SUIVI' ? 'Suivi normal, lot virtuel de 20 pièces proposé.' : 'Lot virtuel de 5 pièces proposé par prudence selon le suivi maintenance.' };
    }), operations };
  }

  async lister(user: JwtUser) {
    if (!user.siteId && user.role !== UserRole.ADMIN) throw new NotFoundException('Aucun site autorisé');
    return this.db.query(`SELECT cy.*, m.code AS machine_code, m.nom AS machine_nom FROM cycles_robot_virtuels cy
      JOIN machines m ON m.id=cy.machine_id JOIN postes_charge p ON p.id=m.poste_charge_id
      WHERE ($1::uuid IS NULL OR p.site_id=$1) ORDER BY cy.created_at DESC LIMIT 50`, [user.siteId]);
  }

  async creer(dto: CreerCycleDto, user: JwtUser) {
    return this.db.transaction(async em => {
      const m = await this.machine(em, user, dto.machineId);
      const op = await this.operation(em, m, dto.operationId);
      if (op && dto.quantite > op.reste) throw new BadRequestException('Quantité supérieure au reste de l’opération');
      const secondes = Math.round(3_600_000 / Number(m.cadence_nominale)) / 1000;
      if (!Number.isFinite(secondes) || secondes <= 0) throw new BadRequestException('Cadence nominale invalide');
      const maintenance = await this.insights.maintenance(user);
      const priorite = maintenance.machines.find(x => x.machineId === m.id)?.priorite || 'DONNEES_INSUFFISANTES';
      const cycle = em.create(CycleRobotVirtuel, { machineId: m.id, operationId: op?.id || null, quantite: dto.quantite,
        secondesPiece: secondes, statut: 'BROUILLON', etapeIndex: 0, piecesTerminees: 0,
        contexte: { machineCode: m.code, ofReference: op?.reference || null, operation: op?.libelle || null,
          prioriteMaintenance: priorite, recommandation: priorite === 'URGENTE' || priorite === 'A_VERIFIER'
            ? 'Faire examiner les alertes avant toute utilisation industrielle.'
            : 'Cadence nominale utilisée pour estimer le cycle. Vérifier les paramètres avec l’opérateur.' },
        journal: [{ action: 'CREER', utilisateurId: user.id, date: new Date().toISOString() }] });
      return em.save(cycle);
    });
  }

  async agir(id: string, action: ActionCycle, user: JwtUser) {
    return this.db.transaction(async em => {
      const cycle = await em.findOne(CycleRobotVirtuel, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!cycle) throw new NotFoundException('Cycle introuvable');
      const m = await this.machine(em, user, cycle.machineId);
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`robot-virtuel:${m.id}`]);
      if (action === 'VALIDER' || action === 'DEMARRER') {
        const op = await this.operation(em, m, cycle.operationId);
        if (op && cycle.quantite > op.reste) throw new ConflictException('Le reste de l’opération a changé');
      }
      if (action === 'DEMARRER') {
        if (m.etat_courant !== 'MARCHE' || m.alarme_courante || !m.derniere_communication ||
          Date.now() - new Date(m.derniere_communication).getTime() > 60_000) throw new ConflictException('Cellule virtuelle indisponible ou en défaut');
        const [autre] = await em.query(`SELECT id FROM cycles_robot_virtuels WHERE machine_id=$1 AND statut='EN_COURS' AND id<>$2 LIMIT 1`, [m.id, id]);
        if (autre) throw new ConflictException('Un cycle est déjà en cours sur cette cellule');
      }
      try { Object.assign(cycle, avancerCycle(cycle, action)); }
      catch { throw new ConflictException('Transition de cycle invalide'); }
      cycle.journal = [...cycle.journal, { action, utilisateurId: user.id, date: new Date().toISOString() }];
      return em.save(cycle);
    });
  }
}

@Controller('robotique/virtuel')
export class RobotiqueVirtuelleController {
  constructor(private readonly service: RobotiqueVirtuelleService) {}
  @Get('catalogue') catalogue(@CurrentUser() user: JwtUser) { return this.service.catalogue(user); }
  @Get('cycles') lister(@CurrentUser() user: JwtUser) { return this.service.lister(user); }
  @Post('cycles') @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR)
  creer(@Body() dto: CreerCycleDto, @CurrentUser() user: JwtUser) { return this.service.creer(dto, user); }
  @Post('cycles/:id/actions') @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR)
  agir(@Param('id', IdPgPipe) id: string, @Body() dto: ActionCycleDto, @CurrentUser() user: JwtUser) { return this.service.agir(id, dto.action, user); }
}

@Module({ imports: [AiModule], controllers: [RobotiqueVirtuelleController], providers: [RobotiqueVirtuelleService] })
export class RobotiqueVirtuelleModule {}
