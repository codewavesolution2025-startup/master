import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { IsIn, IsInt, IsNumber, Max, Min, ValidateIf } from 'class-validator';
import { CurrentUser, JwtUser, Roles } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { IdPgPipe, IsUuid } from '../common/validators/is-uuid';
import { OrdonnancementModule, OrdonnancementService } from './ordonnancement.module';
import { comparerReplanification } from './replanifier';
import { evaluerEconomie } from './economie-decisions';

class ReplanifierDto {
  @IsUuid() siteId: string;
  @IsUuid() machineId: string;
  @IsInt() @Min(15) @Max(480) dureeMinutes: number;
  @IsIn([8, 24, 48]) heures: number;
}

class EvaluationEconomiqueDto {
  @IsIn(['demo', 'erp']) source: 'demo' | 'erp';
  @ValidateIf(o => o.source === 'erp') @IsUuid() siteId?: string;
  @ValidateIf(o => o.source === 'erp') @IsUuid() machineId?: string;
  @IsInt() @Min(15) @Max(480) dureeMinutes: number;
  @IsIn([8, 24, 48]) heures: number;
  @IsNumber() @Min(0) @Max(1000000) coutHeureMachine: number;
  @IsNumber() @Min(0) @Max(1000000) coutHeureRh: number;
  @IsInt() @Min(1) @Max(100) operateursParOperation: number;
  @IsNumber() @Min(0) @Max(1000000) penaliteHeureRetard: number;
  @IsNumber() @Min(0) @Max(1000000) coutReaffectation: number;
  @IsNumber() @Min(0) @Max(1000000) coutHeureImmobilisation: number;
}

@Injectable()
export class ReplanificationService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly planning: OrdonnancementService) {}

  private site(user: JwtUser, siteId: string) {
    if (user.role !== UserRole.ADMIN && (!user.siteId || user.siteId !== siteId)) throw new ForbiddenException('Site non autorisé');
    return { ...user, siteId };
  }

  async machines(user: JwtUser, siteId: string) {
    this.site(user, siteId);
    return this.db.query(`SELECT m.id, m.code, m.nom, c.etat_courant, c.protocole, c.alarme_courante
      FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id
      JOIN connexions_machine c ON c.machine_id=m.id WHERE p.site_id=$1 AND c.actif AND c.protocole<>'SIMULATEUR' ORDER BY m.code`, [siteId]);
  }

  private async calcul(user: JwtUser, dto: ReplanifierDto, instant: number) {
    const scoped = this.site(user, dto.siteId);
    const p = await this.planning.preparer(scoped, dto.heures, false, instant);
    const machine = p.ressources.find(r => r.id === dto.machineId && !r.simulee);
    if (!machine || machine.motif === 'Disponibilité non vérifiée' || machine.motif === 'Machine indisponible') {
      throw new BadRequestException('Cellule réelle connectée introuvable ou disponibilité non vérifiée');
    }
    const debutIncident = instant - 600_000;
    const resultat = comparerReplanification(p.operations, p.ressources, instant, dto.heures, dto.machineId, dto.dureeMinutes, debutIncident);
    const poste = machine.posteId;
    const enCours = p.operations.filter(o => ['EN_COURS', 'SUSPENDUE'].includes(o.statut) &&
      (o.machineId === dto.machineId || (!o.machineId && o.posteId === poste))).map(o => `${o.reference} · Op. ${o.numero}`);
    const changements = resultat.changements.map(c => ({ ...c, actuel: p.dates[c.operationId] || null }));
    const peutValider = changements.length > 0 && !resultat.bloquees.length && !p.sansOperations.length && !enCours.length &&
      changements.every(c => !c.simulee);
    return { empreinte: p.empreinte, resultat: { ...resultat, changements, enCours, sansOperations: p.sansOperations,
      machine: machine.code, debutIncident: new Date(debutIncident).toISOString(), debutPlanning: new Date(instant).toISOString(), peutValider } };
  }

  async proposer(user: JwtUser, dto: ReplanifierDto) {
    this.site(user, dto.siteId);
    const [site] = await this.db.query('SELECT id FROM sites WHERE id=$1 AND actif', [dto.siteId]);
    if (!site) throw new NotFoundException('Site actif introuvable');
    const instant = Date.now() + 600_000;
    const { empreinte, resultat } = await this.calcul(user, dto, instant);
    const [p] = await this.db.query(`INSERT INTO propositions_replanification
      (site_id,machine_id,duree_minutes,horizon,instant,empreinte,resultat,cree_par)
      VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING id, statut, created_at`,
      [dto.siteId, dto.machineId, dto.dureeMinutes, dto.heures, instant, empreinte, JSON.stringify(resultat), user.id]);
    return { ...p, resultat, expireLe: new Date(instant - 300_000).toISOString() };
  }

  async lister(user: JwtUser, siteId: string) {
    this.site(user, siteId);
    return this.db.query(`SELECT id, statut, created_at, valide_le, machine_id, duree_minutes, horizon
      FROM propositions_replanification WHERE site_id=$1 ORDER BY created_at DESC LIMIT 50`, [siteId]);
  }

  async detail(user: JwtUser, id: string) {
    const [p] = await this.db.query('SELECT * FROM propositions_replanification WHERE id=$1', [id]);
    if (!p) throw new NotFoundException('Proposition introuvable');
    this.site(user, p.site_id);
    return { id: p.id, statut: p.statut, resultat: p.resultat, expireLe: new Date(Number(p.instant) - 300_000).toISOString() };
  }

  demo(duree: number) {
    if (!Number.isInteger(duree) || duree < 15 || duree > 480) throw new BadRequestException('Durée invalide');
    const instant = Date.now() + 600_000;
    const ressources = [
      { id: 'r1', code: 'DEMO-ROBOT-01', posteId: 'p', disponible: true, simulee: true },
      { id: 'r2', code: 'DEMO-ROBOT-02', posteId: 'p', disponible: true, simulee: true },
    ];
    const base = { posteId: 'p', machineId: null, statut: 'A_FAIRE', dureeRestanteMin: 60, predecesseurs: null };
    const echeance = new Date(instant + 3 * 3_600_000).toISOString().slice(0, 10);
    const operations = [
      { ...base, id: 'a', ofId: 'of1', reference: 'OF-DEMO-01', numero: 10, libelle: 'Prise', dureeMin: 60, priorite: 1, echeance },
      { ...base, id: 'b', ofId: 'of1', reference: 'OF-DEMO-01', numero: 20, libelle: 'Dépose', dureeMin: 30, priorite: 1, echeance },
      { ...base, id: 'c', ofId: 'of2', reference: 'OF-DEMO-02', numero: 10, libelle: 'Transfert', dureeMin: 45, priorite: 2, echeance },
    ];
    return { statut: 'DEMO', resultat: { ...comparerReplanification(operations, ressources, instant, 24, 'r1', duree, instant - 600_000),
      machine: 'DEMO-ROBOT-01', debutIncident: new Date(instant - 600_000).toISOString(), debutPlanning: new Date(instant).toISOString(),
      peutValider: false, donneesSimulees: true, enCours: [], sansOperations: [] } };
  }

  async evaluerEconomique(user: JwtUser, dto: EvaluationEconomiqueDto) {
    let resultat: ReturnType<typeof comparerReplanification> & {
      machine: string; debutPlanning: string; enCours?: string[]; sansOperations?: string[];
    };
    if (dto.source === 'demo') {
      resultat = this.demo(dto.dureeMinutes).resultat;
    } else {
      const siteId = dto.siteId!, machineId = dto.machineId!;
      this.site(user, siteId);
      const [site] = await this.db.query('SELECT id FROM sites WHERE id=$1 AND actif', [siteId]);
      if (!site) throw new NotFoundException('Site actif introuvable');
      const calcul = await this.calcul(user, { siteId, machineId, dureeMinutes: dto.dureeMinutes, heures: dto.heures }, Date.now() + 600_000);
      resultat = calcul.resultat;
    }
    const evaluation = evaluerEconomie(resultat.affectationsConservees, resultat.changements, dto,
      resultat.maintien.nonPlanifiees > 0 || resultat.replanifie.nonPlanifiees > 0 ||
      !!resultat.sansOperations?.length || !!resultat.enCours?.length, Date.parse(resultat.debutPlanning));
    return { source: dto.source, machine: resultat.machine, debutPlanning: resultat.debutPlanning,
      evaluation, hypotheses: { coutHeureMachine: dto.coutHeureMachine, coutHeureRh: dto.coutHeureRh,
        operateursParOperation: dto.operateursParOperation, penaliteHeureRetard: dto.penaliteHeureRetard,
        coutReaffectation: dto.coutReaffectation, coutHeureImmobilisation: dto.coutHeureImmobilisation },
      sansEcheance: resultat.changements.filter(c => !c.echeance).length };
  }

  async valider(user: JwtUser, id: string) {
    return this.db.transaction(async em => {
      const [p] = await em.query('SELECT * FROM propositions_replanification WHERE id=$1 FOR UPDATE', [id]);
      if (!p) throw new NotFoundException('Proposition introuvable');
      const scoped = this.site(user, p.site_id);
      if (p.statut !== 'PROPOSEE') throw new ConflictException('Proposition déjà traitée');
      if (Date.now() > Number(p.instant) - 300_000) throw new ConflictException('Proposition expirée. Recalculez le planning.');
      // Verrouille les opérations du site avant de contrôler à nouveau les données.
      await em.query(`SELECT o.id FROM of_operations o JOIN ordres_fabrication f ON f.id=o.of_id
        WHERE f.site_id=$1 AND f.statut IN ('LANCE','EN_COURS') ORDER BY o.id FOR UPDATE OF o`, [p.site_id]);
      const { empreinte, resultat } = await this.calcul(scoped, { siteId: p.site_id, machineId: p.machine_id,
        dureeMinutes: p.duree_minutes, heures: p.horizon }, Number(p.instant));
      if (empreinte !== p.empreinte) throw new ConflictException('Les données ont changé. Recalculez la proposition.');
      if (!resultat.peutValider) throw new ConflictException('Proposition incomplète ou opération en cours à examiner');
      for (const c of resultat.changements) {
        const rows = await em.query(`WITH maj AS (UPDATE of_operations o SET machine_id=$2, date_debut_prevue=$3, date_fin_prevue=$4
          FROM ordres_fabrication f WHERE o.id=$1 AND o.of_id=f.id AND f.site_id=$5 AND o.statut='A_FAIRE' RETURNING o.id)
          SELECT id FROM maj`,
          [c.operationId, c.machineId, c.debut, c.fin, p.site_id]);
        if (!rows.length) throw new ConflictException('Une opération a changé. Recalculez.');
      }
      await em.query(`UPDATE propositions_replanification SET statut='VALIDEE', valide_par=$2, valide_le=now() WHERE id=$1`, [id, user.id]);
      return { id, statut: 'VALIDEE', operations: resultat.changements.length };
    });
  }

  async annuler(user: JwtUser, id: string) {
    return this.db.transaction(async em => {
      const [p] = await em.query('SELECT site_id, statut FROM propositions_replanification WHERE id=$1 FOR UPDATE', [id]);
      if (!p) throw new NotFoundException('Proposition introuvable');
      this.site(user, p.site_id);
      if (p.statut !== 'PROPOSEE') throw new ConflictException('Proposition déjà traitée');
      await em.query(`UPDATE propositions_replanification SET statut='ANNULEE' WHERE id=$1`, [id]);
      return { id, statut: 'ANNULEE' };
    });
  }
}

@Controller('production/replanifications')
export class ReplanificationController {
  constructor(private readonly service: ReplanificationService) {}
  @Get('machines') machines(@CurrentUser() user: JwtUser, @Query('siteId', IdPgPipe) siteId: string) { return this.service.machines(user, siteId); }
  @Get('demo') demo(@Query('duree') duree?: string) { return this.service.demo(duree == null ? 90 : Number(duree)); }
  @Post('evaluation-economique') evaluer(@CurrentUser() user: JwtUser, @Body() dto: EvaluationEconomiqueDto) {
    return this.service.evaluerEconomique(user, dto);
  }
  @Get() lister(@CurrentUser() user: JwtUser, @Query('siteId', IdPgPipe) siteId: string) { return this.service.lister(user, siteId); }
  @Get(':id') detail(@CurrentUser() user: JwtUser, @Param('id', IdPgPipe) id: string) { return this.service.detail(user, id); }
  @Post() @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  proposer(@CurrentUser() user: JwtUser, @Body() dto: ReplanifierDto) { return this.service.proposer(user, dto); }
  @Post(':id/valider') @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  valider(@CurrentUser() user: JwtUser, @Param('id', IdPgPipe) id: string) { return this.service.valider(user, id); }
  @Post(':id/annuler') @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  annuler(@CurrentUser() user: JwtUser, @Param('id', IdPgPipe) id: string) { return this.service.annuler(user, id); }
}

@Module({ imports: [OrdonnancementModule], controllers: [ReplanificationController], providers: [ReplanificationService] })
export class ReplanificationModule {}
