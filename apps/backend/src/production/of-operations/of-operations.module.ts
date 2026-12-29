import {
  Controller, Get, Post, Put, Param, Body, Query,
  UseGuards, ParseUUIDPipe, Module, Injectable,
  NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import {
  IsNumber, IsOptional, IsString, Min, MaxLength, IsBoolean,
} from 'class-validator';
import { problemesOperateur, employeDuCompte } from '../../rh/organisation';
import { OrdreFabrication } from '../../database/entities/production.entity';
import { OfOperation, Motif } from '../../database/entities/suivi-production.entity';
import { StatutOF, UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../../auth/decorators/auth.decorators';

import { IsUuid } from '../../common/validators/is-uuid';
// ═══════════════════════════════════════════════════════════════════════════
// Suivi des OF par opération (MCD : OF_OPERATION)
// Les opérations sont créées par fn_lancer_of au lancement de l'OF.
// Terminer une opération crée la déclaration de production correspondante.
// ═══════════════════════════════════════════════════════════════════════════

const OF_ACTIFS: StatutOF[] = [StatutOF.VALIDE, StatutOF.LANCE, StatutOF.EN_COURS];

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class TerminerOperationDto {
  @ApiProperty({ description: 'Quantité bonne sortie de l\'opération' })
  @IsNumber() @Min(0)
  qteBonne: number;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional() @IsNumber() @Min(0)
  qteRebut?: number;

  @ApiProperty({ required: false, description: 'Motif obligatoire si qteRebut > 0' })
  @IsOptional() @IsUuid()
  motifRebutId?: string;

  @ApiProperty({ required: false, description: 'Temps réel en minutes (calculé depuis le démarrage si absent)' })
  @IsOptional() @IsNumber() @Min(0)
  tempsReelMin?: number;

  @ApiProperty({ required: false })
  @IsOptional() @IsString() @MaxLength(500)
  commentaire?: string;
}

export class DemarrerOperationDto {
  @ApiProperty({ required: false, description: 'Employé qui réalise l\'opération (par défaut : fiche liée au compte connecté)' })
  @IsOptional() @IsUuid()
  operateurId?: string;

  @ApiProperty({ required: false, description: 'Démarrer malgré l\'absence d\'habilitation ou un congé' })
  @IsOptional() @IsBoolean()
  forcer?: boolean;
}

export class OperateurOperationDto {
  @ApiProperty({ required: false, nullable: true })
  @IsOptional() @IsUuid()
  operateurId?: string | null;

  @ApiProperty({ required: false })
  @IsOptional() @IsBoolean()
  forcer?: boolean;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class OfOperationsService {
  constructor(
    @InjectRepository(OfOperation) private readonly repo: Repository<OfOperation>,
    @InjectRepository(Motif) private readonly motifRepo: Repository<Motif>,
    private readonly dataSource: DataSource,
  ) {}

  async listerParOf(ofId: string) {
    const of = await this.dataSource.getRepository(OrdreFabrication).findOne({ where: { id: ofId } });
    if (!of) throw new NotFoundException(`OF ${ofId} introuvable`);

    const ops = await this.repo.find({
      where: { ofId },
      relations: ['posteCharge', 'machine'],
      order: { numeroOp: 'ASC' },
    });
    const operations = await this.avecOperateurs(ops);

    const total = operations.length;
    const terminees = operations.filter((o) => o.statut === 'TERMINEE').length;
    const enCours = operations.filter((o) => o.statut === 'EN_COURS').length;

    return {
      ofId,
      statutOf: of.statut,
      operations,
      progression: {
        total,
        terminees,
        enCours,
        pourcentage: total ? Math.round((terminees / total) * 100) : 0,
        tempsPrevuMin: operations.reduce((s, o) => s + Number(o.tempsPrevuMin || 0), 0),
        tempsReelMin: operations.reduce((s, o) => s + Number(o.tempsReelMin || 0), 0),
      },
    };
  }

  /** Pour les OF lancés avant la mise en place du suivi par opération */
  async genererDepuisGamme(ofId: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.chargerOf(em, ofId);
      if (!of.gammeId) throw new BadRequestException('OF sans gamme : aucune opération à générer');
      if (![...OF_ACTIFS, StatutOF.SUSPENDU].includes(of.statut)) {
        throw new BadRequestException(`OF en statut ${of.statut} — doit être lancé`);
      }
      const existantes = await em.count(OfOperation, { where: { ofId } });
      if (existantes > 0) throw new BadRequestException('Les opérations de cet OF existent déjà');

      await em.query(`
        INSERT INTO of_operations (of_id, operation_gamme_id, numero_op, libelle, poste_charge_id, machine_id, temps_prevu_min)
        SELECT $1, og.id, og.numero_op, og.libelle, og.poste_charge_id, og.machine_id,
               og.temps_preparation + og.temps_unitaire * $2 + og.temps_nettoyage
        FROM operations_gamme og WHERE og.gamme_id = $3
      `, [ofId, of.quantitePrevue, of.gammeId]);

      return { message: 'Opérations générées', nombre: await em.count(OfOperation, { where: { ofId } }) };
    });
  }

  async demarrer(opId: string, dto: DemarrerOperationDto = {}, userId?: string) {
    const id = await this.dataSource.transaction(async (em) => {
      const op = await this.chargerOperation(em, opId);
      const of = await this.chargerOf(em, op.ofId);
      this.verifierOfActif(of);
      if (op.statut !== 'A_FAIRE') throw new BadRequestException(`Opération en statut ${op.statut} — doit être A_FAIRE`);

      // Qui fait l'opération : l'employé choisi, sinon celui lié au compte connecté
      let operateurId: string | null = dto.operateurId ?? op.operateurId ?? null;
      if (!operateurId && userId) operateurId = (await employeDuCompte(em, userId))?.id ?? null;
      if (operateurId) await this.controlerOperateur(em, operateurId, op, !!dto.forcer);

      await em.update(OfOperation, opId, { statut: 'EN_COURS', dateDebutReelle: new Date(), operateurId });
      if ([StatutOF.VALIDE, StatutOF.LANCE].includes(of.statut)) await em.update(OrdreFabrication, of.id, { statut: StatutOF.EN_COURS });
      return opId;
    });
    return this.uneOperation(id);
  }

  /** Changer l'opérateur d'une opération (avant ou pendant sa réalisation) */
  async changerOperateur(opId: string, dto: OperateurOperationDto) {
    await this.dataSource.transaction(async (em) => {
      const op = await this.chargerOperation(em, opId, true);
      if (op.statut === 'TERMINEE') throw new BadRequestException('Opération terminée : opérateur figé');
      if (dto.operateurId) await this.controlerOperateur(em, dto.operateurId, op, !!dto.forcer);
      await em.update(OfOperation, opId, { operateurId: dto.operateurId ?? null });
    });
    return this.uneOperation(opId);
  }

  /** Employé actif, présent et habilité sur la machine (ou le poste) de l'opération */
  private async controlerOperateur(em: EntityManager, employeId: string, op: OfOperation, forcer: boolean) {
    const { nom, problemes } = await problemesOperateur(em, employeId, op.machineId ? { machineId: op.machineId } : { posteChargeId: op.posteChargeId });
    if (problemes.length && !forcer) {
      throw new ConflictException({ message: `${nom} : ${problemes.join(' ; ')}`, avertissements: problemes, confirmable: true });
    }
  }

  private async avecOperateurs(ops: OfOperation[]) {
    const ids = [...new Set(ops.map((o) => o.operateurId).filter(Boolean))];
    const noms: any[] = ids.length
      ? await this.dataSource.query(`SELECT id, matricule, nom, prenom FROM employes WHERE id = ANY($1::uuid[])`, [ids])
      : [];
    const parId = new Map(noms.map((n) => [n.id, n]));
    return ops.map((o) => ({ ...o, operateur: o.operateurId ? parId.get(o.operateurId) ?? null : null }));
  }

  private async uneOperation(opId: string) {
    const op = await this.repo.findOne({ where: { id: opId }, relations: ['posteCharge', 'machine'] });
    return op ? (await this.avecOperateurs([op]))[0] : null;
  }

  async suspendre(opId: string) {
    const op = await this.chargerOperation(this.dataSource.manager, opId);
    if (op.statut !== 'EN_COURS') throw new BadRequestException('Seule une opération EN_COURS peut être suspendue');
    await this.repo.update(opId, { statut: 'SUSPENDUE' });
    return this.repo.findOne({ where: { id: opId }, relations: ['posteCharge', 'machine'] });
  }

  async reprendre(opId: string) {
    const op = await this.chargerOperation(this.dataSource.manager, opId);
    const of = await this.chargerOf(this.dataSource.manager, op.ofId);
    this.verifierOfActif(of);
    if (op.statut !== 'SUSPENDUE') throw new BadRequestException('Opération non suspendue');
    await this.repo.update(opId, { statut: 'EN_COURS' });
    return this.repo.findOne({ where: { id: opId }, relations: ['posteCharge', 'machine'] });
  }

  async terminer(opId: string, dto: TerminerOperationDto, userId: string) {
    const qteRebut = dto.qteRebut || 0;

    return this.dataSource.transaction(async (em) => {
      const op = await this.chargerOperation(em, opId, true);
      const of = await this.chargerOf(em, op.ofId);
      this.verifierOfActif(of);

      if (!['A_FAIRE', 'EN_COURS'].includes(op.statut)) {
        throw new BadRequestException(`Opération en statut ${op.statut} — ne peut pas être terminée`);
      }
      if (!op.operationGammeId) {
        throw new BadRequestException('Opération sans lien avec la gamme : déclaration impossible');
      }

      let motif: Motif | null = null;
      if (qteRebut > 0) {
        if (!dto.motifRebutId) throw new BadRequestException('Un motif de rebut est obligatoire quand il y a du rebut');
        motif = await em.findOne(Motif, { where: { id: dto.motifRebutId } });
        if (!motif || motif.categorie !== 'REBUT') throw new BadRequestException('Motif de rebut invalide');
      }

      const maintenant = new Date();
      const debut = op.dateDebutReelle ? new Date(op.dateDebutReelle) : maintenant;
      const tempsReel = dto.tempsReelMin ?? Math.max(0, Math.round((maintenant.getTime() - debut.getTime()) / 600) / 100);

      const operateurId = op.operateurId ?? (await employeDuCompte(em, userId))?.id ?? null;
      await em.update(OfOperation, opId, {
        operateurId,
        statut: 'TERMINEE',
        qteBonne: dto.qteBonne,
        qteRebut,
        tempsReelMin: tempsReel,
        dateDebutReelle: debut,
        dateFinReelle: maintenant,
      });

      // Déclaration de production (historique, coûts MO et traçabilité)
      await em.query(`
        INSERT INTO declarations_production
          (of_id, operation_id, of_operation_id, operateur_id, quantite_produite, quantite_rebut,
           code_motif_rebut, motif_rebut_id, temps_production, commentaire)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [of.id, op.operationGammeId, opId, userId, dto.qteBonne, qteRebut,
          motif?.code ?? null, motif?.id ?? null, tempsReel, dto.commentaire ?? null]);

      // Mise à jour de l'OF : rebut cumulé, quantité produite = sortie de la dernière opération
      await em.query(`
        UPDATE ordres_fabrication o SET
          quantite_rebut = (SELECT COALESCE(SUM(qte_rebut), 0) FROM of_operations WHERE of_id = o.id),
          quantite_produite = COALESCE((
            SELECT x.qte_bonne FROM of_operations x
            WHERE x.of_id = o.id AND x.statut = 'TERMINEE'
              AND x.numero_op = (SELECT MAX(numero_op) FROM of_operations WHERE of_id = o.id)
          ), o.quantite_produite),
          statut = CASE
            WHEN NOT EXISTS (SELECT 1 FROM of_operations WHERE of_id = o.id AND statut <> 'TERMINEE') THEN 'TERMINE'::statut_of
            ELSE 'EN_COURS'::statut_of END,
          updated_at = NOW()
        WHERE o.id = $1
      `, [of.id]);

      return em.findOne(OfOperation, { where: { id: opId }, relations: ['posteCharge', 'machine'] });
    });
  }

  listerMotifs(categorie?: string) {
    return this.motifRepo.find({
      where: { actif: true, ...(categorie ? { categorie: categorie as any } : {}) },
      order: { libelle: 'ASC' },
    });
  }

  // ── Utilitaires ────────────────────────────────────────────────────────────
  private async chargerOperation(em: EntityManager, opId: string, verrou = false) {
    const op = await em.findOne(OfOperation, {
      where: { id: opId },
      ...(verrou ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!op) throw new NotFoundException(`Opération ${opId} introuvable`);
    return op;
  }

  private async chargerOf(em: EntityManager, ofId: string) {
    const of = await em.findOne(OrdreFabrication, { where: { id: ofId } });
    if (!of) throw new NotFoundException(`OF ${ofId} introuvable`);
    return of;
  }

  private verifierOfActif(of: OrdreFabrication) {
    if (!OF_ACTIFS.includes(of.statut)) {
      throw new BadRequestException(`OF en statut ${of.statut} — doit être LANCE ou EN_COURS`);
    }
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('production')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class OfOperationsController {
  constructor(private readonly service: OfOperationsService) {}

  @Get('ordres-fabrication/:id/operations')
  @ApiOperation({ summary: 'Opérations d\'un OF avec progression' })
  lister(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.listerParOf(id);
  }

  @Post('ordres-fabrication/:id/operations/generer')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  @ApiOperation({ summary: 'Générer les opérations depuis la gamme (OF lancés avant le suivi par opération)' })
  generer(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.genererDepuisGamme(id);
  }

  @Put('of-operations/:opId/demarrer')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR)
  @ApiOperation({ summary: 'Démarrer une opération (A_FAIRE → EN_COURS)' })
  demarrer(
    @Param('opId', ParseUUIDPipe) opId: string,
    @Body() dto: DemarrerOperationDto,
    @CurrentUser() user: JwtUser,
  ) {
    return this.service.demarrer(opId, dto || {}, user?.id);
  }

  @Put('of-operations/:opId/operateur')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  @ApiOperation({ summary: 'Changer l\'opérateur d\'une opération (contrôle d\'habilitation)' })
  changerOperateur(@Param('opId', ParseUUIDPipe) opId: string, @Body() dto: OperateurOperationDto) {
    return this.service.changerOperateur(opId, dto);
  }

  @Put('of-operations/:opId/suspendre')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR)
  @ApiOperation({ summary: 'Suspendre une opération en cours' })
  suspendre(@Param('opId', ParseUUIDPipe) opId: string) {
    return this.service.suspendre(opId);
  }

  @Put('of-operations/:opId/reprendre')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR)
  @ApiOperation({ summary: 'Reprendre une opération suspendue' })
  reprendre(@Param('opId', ParseUUIDPipe) opId: string) {
    return this.service.reprendre(opId);
  }

  @Put('of-operations/:opId/terminer')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR)
  @ApiOperation({ summary: 'Terminer une opération — crée la déclaration de production' })
  terminer(
    @Param('opId', ParseUUIDPipe) opId: string,
    @Body() dto: TerminerOperationDto,
    @CurrentUser() user: JwtUser,
  ) {
    return this.service.terminer(opId, dto, user.id);
  }

  @Get('motifs')
  @ApiOperation({ summary: 'Motifs d\'arrêt ou de rebut' })
  @ApiQuery({ name: 'categorie', required: false, enum: ['ARRET', 'REBUT'] })
  motifs(@Query('categorie') categorie?: string) {
    return this.service.listerMotifs(categorie);
  }
}

// ── Module ───────────────────────────────────────────────────────────────────
@Module({
  imports: [TypeOrmModule.forFeature([OfOperation, Motif, OrdreFabrication])],
  controllers: [OfOperationsController],
  providers: [OfOperationsService],
})
export class OfOperationsModule {}
