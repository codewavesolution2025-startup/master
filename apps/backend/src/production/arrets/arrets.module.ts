import {
  Controller, Get, Post, Put, Param, Body, Query,
  UseGuards, ParseUUIDPipe, Module, Injectable,
  NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { IsOptional, IsString, IsDateString, MaxLength } from 'class-validator';
import { ArretProduction, Motif } from '../../database/entities/suivi-production.entity';
import { Machine } from '../../database/entities/ressource.entity';
import { PosteCharge } from '../../database/entities/production.entity';
import { UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../../auth/decorators/auth.decorators';
import { IsUuid } from '../../common/validators/is-uuid';

// ═══════════════════════════════════════════════════════════════════════════
// Arrêts de production et TRS réel (Disponibilité × Performance × Qualité)
// ═══════════════════════════════════════════════════════════════════════════

const ROLES_SAISIE = [UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR];

/** État machine imposé automatiquement par un arrêt en cours, selon son motif */
const ETAT_PAR_MOTIF: Record<string, 'EN_PANNE' | 'MAINTENANCE'> = {
  PANNE: 'EN_PANNE',
  MAINT_PREV: 'MAINTENANCE',
};

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class DeclarerArretDto {
  @ApiProperty() @IsUuid() posteChargeId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() machineId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() ofId?: string;
  @ApiProperty() @IsUuid() motifId: string;
  @ApiProperty({ required: false, description: 'Maintenant si absent' }) @IsOptional() @IsDateString() dateDebut?: string;
  @ApiProperty({ required: false, description: 'Vide = arrêt en cours' }) @IsOptional() @IsDateString() dateFin?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

export class RequalifierArretDto {
  @ApiProperty() @IsUuid() motifId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

export class TerminerArretDto {
  @ApiProperty({ required: false, description: 'Maintenant si absent' }) @IsOptional() @IsDateString() dateFin?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class ArretsService {
  constructor(
    @InjectRepository(ArretProduction) private readonly repo: Repository<ArretProduction>,
    private readonly dataSource: DataSource,
  ) {}

  async lister(f: { posteChargeId?: string; enCours?: boolean; periodeJours?: number }) {
    const qb = this.repo.createQueryBuilder('a')
      .leftJoinAndSelect('a.posteCharge', 'poste')
      .leftJoinAndSelect('a.machine', 'machine')
      .leftJoinAndSelect('a.motif', 'motif')
      .leftJoinAndSelect('a.of', 'of')
      .orderBy('a.dateDebut', 'DESC');
    if (f.posteChargeId) qb.andWhere('a.poste_charge_id = :p', { p: f.posteChargeId });
    if (f.enCours) qb.andWhere('a.date_fin IS NULL');
    if (f.periodeJours) {
      // Les dates d'arrêt sont écrites par Node : on compare avec une date calculée côté Node (même fuseau)
      const depuis = new Date(Date.now() - f.periodeJours * 86_400_000);
      qb.andWhere('(a.date_fin IS NULL OR a.date_fin >= :depuis)', { depuis });
    }
    const arrets = await qb.take(500).getMany();
    // Arrêts en cours en premier, puis du plus récent au plus ancien
    return arrets.sort((x, y) => Number(!!x.dateFin) - Number(!!y.dateFin));
  }

  async declarer(dto: DeclarerArretDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const poste = await em.findOne(PosteCharge, { where: { id: dto.posteChargeId } });
      if (!poste) throw new NotFoundException('Poste de charge introuvable');

      const motif = await em.findOne(Motif, { where: { id: dto.motifId } });
      if (!motif || motif.categorie !== 'ARRET') throw new BadRequestException('Motif d\'arrêt invalide');

      if (dto.machineId) {
        const machine = await em.findOne(Machine, { where: { id: dto.machineId } });
        if (!machine) throw new NotFoundException('Machine introuvable');
        if (machine.posteChargeId && machine.posteChargeId !== dto.posteChargeId) {
          throw new BadRequestException('Cette machine n\'est pas rattachée à ce poste');
        }
      }

      const dateDebut = dto.dateDebut ? new Date(dto.dateDebut) : new Date();
      const dateFin = dto.dateFin ? new Date(dto.dateFin) : null;
      if (dateFin && dateFin < dateDebut) throw new BadRequestException('La fin doit être après le début');
      if (dateDebut.getTime() > Date.now() + 5 * 60 * 1000) throw new BadRequestException('Le début ne peut pas être dans le futur');

      const arret = await em.save(ArretProduction, em.create(ArretProduction, {
        posteChargeId: dto.posteChargeId,
        machineId: dto.machineId,
        ofId: dto.ofId,
        motifId: dto.motifId,
        dateDebut,
        dateFin: dateFin ?? undefined,
        commentaire: dto.commentaire,
        createdBy: userId,
      }));

      await this.synchroniserEtatMachine(em, dto.machineId);
      return this.trouver(em, arret.id);
    });
  }

  async terminer(id: string, dto: TerminerArretDto) {
    return this.dataSource.transaction(async (em) => {
      const arret = await em.findOne(ArretProduction, { where: { id } });
      if (!arret) throw new NotFoundException('Arrêt introuvable');
      if (arret.dateFin) throw new BadRequestException('Cet arrêt est déjà terminé');

      const dateFin = dto.dateFin ? new Date(dto.dateFin) : new Date();
      if (dateFin < new Date(arret.dateDebut)) throw new BadRequestException('La fin doit être après le début');

      await em.update(ArretProduction, id, {
        dateFin,
        ...(dto.commentaire ? { commentaire: dto.commentaire } : {}),
      });
      await this.synchroniserEtatMachine(em, arret.machineId);
      return this.trouver(em, id);
    });
  }

  /** Change le motif d'un arrêt (typiquement un arrêt détecté par l'automate, « non qualifié ») */
  async requalifier(id: string, dto: RequalifierArretDto) {
    return this.dataSource.transaction(async (em) => {
      const arret = await em.findOne(ArretProduction, { where: { id } });
      if (!arret) throw new NotFoundException('Arrêt introuvable');
      const motif = await em.findOne(Motif, { where: { id: dto.motifId } });
      if (!motif || motif.categorie !== 'ARRET') throw new BadRequestException('Motif d\'arrêt invalide');
      await em.update(ArretProduction, id, {
        motifId: dto.motifId,
        ...(dto.commentaire ? { commentaire: dto.commentaire } : {}),
      });
      await this.synchroniserEtatMachine(em, arret.machineId);
      return this.trouver(em, id);
    });
  }

  /**
   * Machine avec un arrêt PANNE en cours → EN_PANNE ; MAINT_PREV en cours → MAINTENANCE ;
   * sinon → DISPONIBLE (sauf si elle a été mise HORS_SERVICE à la main).
   */
  async synchroniserEtatMachine(em: EntityManager, machineId?: string | null) {
    if (!machineId) return;
    const machine = await em.findOne(Machine, { where: { id: machineId } });
    if (!machine || machine.etat === 'HORS_SERVICE') return;

    const enCours: { code: string }[] = await em.query(`
      SELECT m.code FROM arrets_production a JOIN motifs m ON m.id = a.motif_id
      WHERE a.machine_id = $1 AND a.date_fin IS NULL
    `, [machineId]);

    let etat: 'DISPONIBLE' | 'EN_PANNE' | 'MAINTENANCE';
    if (enCours.some((a) => ETAT_PAR_MOTIF[a.code] === 'EN_PANNE')) etat = 'EN_PANNE';
    else if (enCours.some((a) => ETAT_PAR_MOTIF[a.code] === 'MAINTENANCE')) etat = 'MAINTENANCE';
    // Plus d'arrêt PANNE / MAINT_PREV en cours (terminé ou requalifié) : la machine redevient disponible
    else if (['EN_PANNE', 'MAINTENANCE'].includes(machine.etat)) etat = 'DISPONIBLE';
    else return;

    if (machine.etat !== etat) await em.update(Machine, machineId, { etat });
  }

  private async trouver(em: EntityManager, id: string) {
    return em.findOne(ArretProduction, { where: { id }, relations: ['posteCharge', 'machine', 'motif', 'of'] });
  }

  // ── TRS réel ───────────────────────────────────────────────────────────────
  /**
   * TRS = Disponibilité × Performance × Qualité, par poste de charge.
   *  - Temps d'ouverture : calendrier du poste s'il existe, sinon capacité h/jour × jours ouvrés (lun-ven).
   *  - Disponibilité = (ouverture − arrêts) / ouverture
   *  - Performance   = temps théorique (quantités × temps unitaire gamme) / temps de fonctionnement
   *  - Qualité       = pièces bonnes / pièces totales
   */
  async trsReel(periodeJours = 30) {
    // Bornes calculées côté Node : les dates d'arrêt sont écrites par Node (même fuseau horaire)
    const fin = new Date();
    const debut = new Date(fin.getTime() - periodeJours * 86_400_000);

    const lignes: any[] = await this.dataSource.query(`
      WITH periode AS (
        SELECT $2::timestamp AS debut, $3::timestamp AS fin
      ),
      jours AS (
        SELECT d::date AS jour, EXTRACT(ISODOW FROM d)::int AS dow
        FROM periode, generate_series(date_trunc('day', periode.debut), periode.fin, INTERVAL '1 day') d
      ),
      ouverture AS (
        SELECT p.id AS poste_id,
          CASE WHEN EXISTS (SELECT 1 FROM calendriers_poste c WHERE c.poste_charge_id = p.id AND c.actif)
            THEN (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (c.heure_fin - c.heure_debut)) / 60), 0)
                  FROM jours j JOIN calendriers_poste c
                    ON c.poste_charge_id = p.id AND c.actif AND c.jour_semaine = j.dow)
            ELSE (SELECT count(*) FROM jours WHERE dow <= 5) * p.capacite_h_jour * 60
          END AS ouverture_min
        FROM postes_charge p WHERE p.actif
      ),
      arrets AS (
        SELECT a.poste_charge_id AS poste_id,
               SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE(a.date_fin, per.fin), per.fin) - GREATEST(a.date_debut, per.debut))) / 60) AS arret_min,
               count(*) AS nb_arrets
        FROM arrets_production a, periode per
        WHERE a.date_debut < per.fin AND COALESCE(a.date_fin, per.fin) > per.debut
        GROUP BY a.poste_charge_id
      ),
      prod AS (
        SELECT og.poste_charge_id AS poste_id,
               SUM(d.quantite_produite) AS bonnes,
               SUM(d.quantite_rebut) AS rebut,
               SUM((d.quantite_produite + d.quantite_rebut) * og.temps_unitaire) AS temps_theorique_min
        FROM declarations_production d
        JOIN operations_gamme og ON og.id = d.operation_id
        WHERE d.date_declaration >= NOW() - make_interval(days => $1)
        GROUP BY og.poste_charge_id
      )
      SELECT p.id AS poste_id, p.code, p.libelle, p.taux_rendement AS cible,
             o.ouverture_min, COALESCE(a.arret_min, 0) AS arret_min, COALESCE(a.nb_arrets, 0) AS nb_arrets,
             COALESCE(pr.bonnes, 0) AS bonnes, COALESCE(pr.rebut, 0) AS rebut,
             COALESCE(pr.temps_theorique_min, 0) AS temps_theorique_min
      FROM postes_charge p
      JOIN ouverture o ON o.poste_id = p.id
      LEFT JOIN arrets a ON a.poste_id = p.id
      LEFT JOIN prod pr ON pr.poste_id = p.id
      ORDER BY p.code
    `, [periodeJours, debut, fin]);

    const pct = (v: number) => Math.round(v * 1000) / 10;
    const postes = lignes.map((l) => {
      const ouverture = Number(l.ouverture_min);
      const arret = Math.min(Number(l.arret_min), ouverture);
      const fonctionnement = Math.max(0, ouverture - arret);
      const bonnes = Number(l.bonnes), rebut = Number(l.rebut);
      const theorique = Number(l.temps_theorique_min);

      const D = ouverture > 0 ? fonctionnement / ouverture : 0;
      const P = fonctionnement > 0 ? Math.min(1, theorique / fonctionnement) : 0;
      const aProduit = bonnes + rebut > 0;
      const Q = aProduit ? bonnes / (bonnes + rebut) : 1;
      return {
        posteId: l.poste_id, code: l.code, libelle: l.libelle, cible: Number(l.cible),
        ouvertureMin: Math.round(ouverture), arretMin: Math.round(arret), nbArrets: Number(l.nb_arrets),
        fonctionnementMin: Math.round(fonctionnement), tempsTheoriqueMin: Math.round(theorique),
        bonnes, rebut,
        // Qualité non calculable sans production : null (affiché « — »)
        disponibilite: pct(D), performance: pct(P), qualite: aProduit ? pct(Q) : null, trs: pct(D * P * Q),
      };
    });

    const motifs = await this.dataSource.query(`
      SELECT m.code, m.libelle, count(*)::int AS nb,
             ROUND(SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE(a.date_fin, $2::timestamp), $2::timestamp) - GREATEST(a.date_debut, $1::timestamp))) / 60)::numeric, 0) AS duree_min
      FROM arrets_production a JOIN motifs m ON m.id = a.motif_id
      WHERE a.date_debut < $2::timestamp AND COALESCE(a.date_fin, $2::timestamp) > $1::timestamp
      GROUP BY m.code, m.libelle
      ORDER BY duree_min DESC
    `, [debut, fin]);

    const tot = postes.reduce((s, p) => ({
      ouverture: s.ouverture + p.ouvertureMin, arret: s.arret + p.arretMin,
      theorique: s.theorique + p.tempsTheoriqueMin, bonnes: s.bonnes + p.bonnes, rebut: s.rebut + p.rebut,
    }), { ouverture: 0, arret: 0, theorique: 0, bonnes: 0, rebut: 0 });
    const fct = Math.max(0, tot.ouverture - tot.arret);
    const D = tot.ouverture ? fct / tot.ouverture : 0;
    const P = fct ? Math.min(1, tot.theorique / fct) : 0;
    const aProduitG = tot.bonnes + tot.rebut > 0;
    const Q = aProduitG ? tot.bonnes / (tot.bonnes + tot.rebut) : 1;

    return {
      periodeJours,
      global: { disponibilite: pct(D), performance: pct(P), qualite: aProduitG ? pct(Q) : null, trs: pct(D * P * Q), arretMin: tot.arret },
      postes,
      motifs: motifs.map((m: any) => ({ code: m.code, libelle: m.libelle, nb: m.nb, dureeMin: Number(m.duree_min) })),
    };
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('production')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class ArretsController {
  constructor(private readonly service: ArretsService) {}

  @Get('arrets')
  @ApiQuery({ name: 'posteChargeId', required: false })
  @ApiQuery({ name: 'enCours', required: false, type: Boolean })
  @ApiQuery({ name: 'periode', required: false, type: Number })
  @ApiOperation({ summary: 'Arrêts de production (en cours en premier)' })
  lister(
    @Query('posteChargeId') posteChargeId?: string,
    @Query('enCours') enCours?: string,
    @Query('periode') periode?: string,
  ) {
    return this.service.lister({ posteChargeId, enCours: enCours === 'true', periodeJours: periode ? Number(periode) : undefined });
  }

  @Post('arrets')
  @Roles(...ROLES_SAISIE)
  @ApiOperation({ summary: 'Déclarer un arrêt (sans date de fin = arrêt en cours)' })
  declarer(@Body() dto: DeclarerArretDto, @CurrentUser() user: JwtUser) {
    return this.service.declarer(dto, user.id);
  }

  @Put('arrets/:id/terminer')
  @Roles(...ROLES_SAISIE)
  @ApiOperation({ summary: 'Terminer un arrêt en cours' })
  terminer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TerminerArretDto) {
    return this.service.terminer(id, dto);
  }

  @Put('arrets/:id/motif')
  @Roles(...ROLES_SAISIE)
  @ApiOperation({ summary: 'Requalifier le motif d\'un arrêt (ex. arrêt automate non qualifié)' })
  requalifier(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RequalifierArretDto) {
    return this.service.requalifier(id, dto);
  }

  @Get('reporting/trs-reel')
  @ApiQuery({ name: 'periode', required: false, type: Number })
  @ApiOperation({ summary: 'TRS réel par poste : disponibilité × performance × qualité' })
  trsReel(@Query('periode') periode?: string) {
    return this.service.trsReel(periode ? Math.min(365, Math.max(1, Number(periode))) : 30);
  }
}

// ── Module ───────────────────────────────────────────────────────────────────
@Module({
  imports: [TypeOrmModule.forFeature([ArretProduction, Motif, Machine, PosteCharge])],
  controllers: [ArretsController],
  providers: [ArretsService],
  exports: [ArretsService],
})
export class ArretsModule {}
