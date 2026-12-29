import {
  Controller, Get, Post, Put, Delete, Param, Body, Query, UseGuards, Module,
  Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  IsOptional, IsString, IsNumber, IsDateString, IsBoolean, IsInt, IsEmail, MaxLength, Min, Max,
} from 'class-validator';
import { DataSource } from 'typeorm';
import {
  Devis, LigneDevis, Facture, LigneFacture, Reglement, TarifClient, ParametresSociete,
} from '../database/entities/vente.entity';
import { UserRole } from '../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../auth/guards/auth.guard';
import { Roles } from '../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../common/validators/is-uuid';
import { ExpeditionsModule } from '../expeditions/expeditions.module';
import { VentesCommunService, aujourdhui, arrondi2 } from './ventes-commun';
import { DevisController, DevisService, ROLES_VENTE } from './devis';
import { FacturesController, FacturesService } from './factures';

// ═══════════════════════════════════════════════════════════════════════════
// Module Ventes : tableau des ventes, tarifs, prix proposé, paramètres société,
// devis (devis.ts) et factures (factures.ts). Commandes et BL : expeditions.module.
// ═══════════════════════════════════════════════════════════════════════════

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class TarifDto {
  @ApiProperty({ required: false, description: 'Vide = tarif général' }) @IsOptional() @IsUuid() clientId?: string | null;
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty({ required: false, default: 1 }) @IsOptional() @IsNumber() @Min(0.001) quantiteMin?: number;
  @ApiProperty() @IsNumber() @Min(0) prixUnitaire: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) remisePct?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateDebut?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateFin?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() actif?: boolean;
}

export class ParametresSocieteDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(150) raisonSociale?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) formeJuridique?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(30) capital?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(14) siret?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(80) rcs?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(20) tvaIntracom?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() adresse?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(10) codePostal?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(80) ville?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) pays?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(30) telephone?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsEmail() email?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(150) siteWeb?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(34) iban?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(11) bic?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() mentionsFacture?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() @Min(1) @Max(365) validiteDevisJours?: number;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class VentesService {
  constructor(private readonly dataSource: DataSource) {}

  // Tarifs
  async tarifs(f: { articleId?: string; clientId?: string }) {
    const qb = this.dataSource.getRepository(TarifClient).createQueryBuilder('t')
      .leftJoinAndSelect('t.client', 'client')
      .leftJoinAndSelect('t.article', 'article')
      .orderBy('article.reference', 'ASC').addOrderBy('client.raisonSociale', 'ASC', 'NULLS FIRST').addOrderBy('t.quantiteMin', 'ASC')
      .take(1000);
    if (f.articleId) qb.andWhere('t.article_id = :a', { a: f.articleId });
    if (f.clientId === 'GENERAL') qb.andWhere('t.client_id IS NULL');
    else if (f.clientId) qb.andWhere('t.client_id = :c', { c: f.clientId });
    return qb.getMany();
  }

  async creerTarif(dto: TarifDto) {
    this.verifierDates(dto);
    const repo = this.dataSource.getRepository(TarifClient);
    const t = await repo.save(repo.create({ ...dto, clientId: dto.clientId || null, quantiteMin: dto.quantiteMin ?? 1, remisePct: dto.remisePct ?? 0 }));
    return repo.findOne({ where: { id: t.id }, relations: ['client', 'article'] });
  }

  async modifierTarif(id: string, dto: TarifDto) {
    if (!UUID_PG_REGEX.test(id)) throw new BadRequestException('Identifiant invalide');
    this.verifierDates(dto);
    const repo = this.dataSource.getRepository(TarifClient);
    if (!(await repo.exist({ where: { id } }))) throw new NotFoundException('Tarif introuvable');
    await repo.update(id, { ...dto, clientId: dto.clientId || null });
    return repo.findOne({ where: { id }, relations: ['client', 'article'] });
  }

  async supprimerTarif(id: string) {
    if (!UUID_PG_REGEX.test(id)) throw new BadRequestException('Identifiant invalide');
    const r = await this.dataSource.getRepository(TarifClient).delete(id);
    if (!r.affected) throw new NotFoundException('Tarif introuvable');
    return { ok: true };
  }

  private verifierDates(dto: TarifDto) {
    if (dto.dateDebut && dto.dateFin && dto.dateFin < dto.dateDebut) {
      throw new BadRequestException('La date de fin doit suivre la date de début');
    }
  }

  // Paramètres société
  async parametres() {
    const repo = this.dataSource.getRepository(ParametresSociete);
    return (await repo.findOne({ where: { id: 1 } })) ?? repo.save(repo.create({ id: 1, raisonSociale: 'Ma société' }));
  }

  async modifierParametres(dto: ParametresSocieteDto) {
    await this.parametres();
    await this.dataSource.getRepository(ParametresSociete).update(1, dto);
    return this.parametres();
  }

  /** Tableau des ventes : CA, encours, retards, carnet de commandes, devis, top clients, 12 mois */
  async tableau() {
    const j = aujourdhui();
    const [a, m] = [Number(j.slice(0, 4)), Number(j.slice(5, 7))];
    const debutMois = `${j.slice(0, 7)}-01`;
    const debutAnnee = `${a}-01-01`;
    const pm = m === 1 ? { a: a - 1, m: 12 } : { a, m: m - 1 };
    const debutMoisPrec = `${pm.a}-${String(pm.m).padStart(2, '0')}-01`;
    const debut12 = (() => { const d = new Date(a, m - 12, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; })();

    const q = (sql: string, p: any[] = []) => this.dataSource.query(sql, p);
    // CA net HT = factures − avoirs émis
    const caNet = `SUM(CASE type WHEN 'AVOIR' THEN -montant_ht ELSE montant_ht END)`;
    const emises = `reference IS NOT NULL AND statut <> 'ANNULEE'`;

    const [[ca], [encours], [carnet], [aFacturer], [devis], mois, top, retards] = await Promise.all([
      q(`SELECT
           COALESCE(${caNet} FILTER (WHERE date_facture >= $1), 0) AS mois,
           COALESCE(${caNet} FILTER (WHERE date_facture >= $2 AND date_facture < $1), 0) AS mois_prec,
           COALESCE(${caNet} FILTER (WHERE date_facture >= $3), 0) AS annee
         FROM factures WHERE ${emises}`, [debutMois, debutMoisPrec, debutAnnee]),
      q(`SELECT COALESCE(SUM(montant_ttc - montant_regle), 0) AS total,
                COALESCE(SUM(montant_ttc - montant_regle) FILTER (WHERE date_echeance < $1), 0) AS echu,
                count(*) FILTER (WHERE date_echeance < $1)::int AS nb_retard
         FROM factures WHERE type = 'FACTURE' AND statut IN ('EMISE','PARTIELLEMENT_PAYEE')`, [j]),
      q(`SELECT count(*)::int AS nb, COALESCE(SUM(montant_ht), 0) AS montant
         FROM commandes_clients WHERE statut NOT IN ('LIVREE','FACTUREE','CLOSE','ANNULEE')`),
      q(`SELECT count(DISTINCT b.id)::int AS nb_bl,
                COALESCE(SUM(lb.quantite * lc.prix_unitaire * (1 - lc.remise_pct / 100)), 0) AS montant
         FROM lignes_bl lb JOIN bons_livraison b ON b.id = lb.bl_id
         LEFT JOIN lignes_commande_client lc ON lc.id = lb.ligne_commande_id
         WHERE b.statut IN ('EXPEDIE','LIVRE') AND NOT EXISTS (SELECT 1 FROM lignes_facture lf WHERE lf.ligne_bl_id = lb.id)`),
      q(`SELECT count(*) FILTER (WHERE statut = 'ENVOYE')::int AS en_attente,
                COALESCE(SUM(montant_ht) FILTER (WHERE statut = 'ENVOYE'), 0) AS montant_en_attente,
                count(*) FILTER (WHERE statut IN ('ACCEPTE','TRANSFORME') AND date_devis >= $1)::int AS gagnes,
                count(*) FILTER (WHERE statut IN ('ACCEPTE','TRANSFORME','REFUSE','EXPIRE') AND date_devis >= $1)::int AS conclus
         FROM devis`, [debut12]),
      q(`SELECT to_char(date_facture, 'YYYY-MM') AS mois, ${caNet} AS ca
         FROM factures WHERE ${emises} AND date_facture >= $1 GROUP BY 1 ORDER BY 1`, [debut12]),
      q(`SELECT c.id, c.code, c.raison_sociale, SUM(CASE f.type WHEN 'AVOIR' THEN -f.montant_ht ELSE f.montant_ht END) AS ca
         FROM factures f JOIN clients c ON c.id = f.client_id
         WHERE f.reference IS NOT NULL AND f.statut <> 'ANNULEE' AND f.date_facture >= $1
         GROUP BY c.id, c.code, c.raison_sociale ORDER BY ca DESC LIMIT 5`, [debut12]),
      q(`SELECT f.id, f.reference, f.date_echeance::text AS date_echeance, f.montant_ttc - f.montant_regle AS reste,
                c.raison_sociale, ($1::date - f.date_echeance) AS jours
         FROM factures f JOIN clients c ON c.id = f.client_id
         WHERE f.type = 'FACTURE' AND f.statut IN ('EMISE','PARTIELLEMENT_PAYEE') AND f.date_echeance < $1
         ORDER BY f.date_echeance LIMIT 10`, [j]),
    ]);

    // Série continue sur 12 mois (mois sans facture = 0)
    const serie: { mois: string; ca: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(a, m - 1 - i, 1);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      serie.push({ mois: k, ca: arrondi2(Number(mois.find((x: any) => x.mois === k)?.ca ?? 0)) });
    }

    return {
      date: j,
      ca: { mois: Number(ca.mois), moisPrecedent: Number(ca.mois_prec), annee: Number(ca.annee) },
      encours: { total: Number(encours.total), echu: Number(encours.echu), nbRetard: encours.nb_retard },
      carnet: { nb: carnet.nb, montantHt: Number(carnet.montant) },
      aFacturer: { nbBl: aFacturer.nb_bl, montantHt: arrondi2(Number(aFacturer.montant)) },
      devis: {
        enAttente: devis.en_attente, montantEnAttente: Number(devis.montant_en_attente),
        tauxTransformation: devis.conclus ? Math.round((devis.gagnes / devis.conclus) * 1000) / 10 : null,
      },
      serie12Mois: serie,
      topClients: top.map((t: any) => ({ id: t.id, code: t.code, raisonSociale: t.raison_sociale, ca: Number(t.ca) })),
      retards: retards.map((r: any) => ({ id: r.id, reference: r.reference, dateEcheance: r.date_echeance, reste: Number(r.reste), client: r.raison_sociale, jours: Number(r.jours) })),
    };
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('ventes')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('ventes')
export class VentesController {
  constructor(
    private readonly service: VentesService,
    private readonly commun: VentesCommunService,
  ) {}

  @Get('tableau') @ApiOperation({ summary: 'Tableau des ventes' })
  tableau() { return this.service.tableau(); }

  @Get('prix')
  @ApiQuery({ name: 'articleId' }) @ApiQuery({ name: 'clientId', required: false }) @ApiQuery({ name: 'quantite', required: false, type: Number })
  @ApiOperation({ summary: 'Prix proposé (tarif client, tarif général ou prix de l\'article)' })
  prix(@Query('articleId') articleId: string, @Query('clientId') clientId?: string, @Query('quantite') quantite?: string) {
    if (!articleId || !UUID_PG_REGEX.test(articleId)) throw new BadRequestException('articleId invalide');
    if (clientId && !UUID_PG_REGEX.test(clientId)) throw new BadRequestException('clientId invalide');
    return this.commun.prixPropose(articleId, clientId || null, quantite ? Math.max(0.001, Number(quantite)) : 1);
  }

  @Get('tarifs') @ApiQuery({ name: 'articleId', required: false }) @ApiQuery({ name: 'clientId', required: false, description: 'GENERAL = tarifs généraux' })
  tarifs(@Query('articleId') articleId?: string, @Query('clientId') clientId?: string) { return this.service.tarifs({ articleId, clientId }); }

  @Post('tarifs') @Roles(...ROLES_VENTE)
  creerTarif(@Body() dto: TarifDto) { return this.service.creerTarif(dto); }

  @Put('tarifs/:id') @Roles(...ROLES_VENTE)
  modifierTarif(@Param('id') id: string, @Body() dto: TarifDto) { return this.service.modifierTarif(id, dto); }

  @Delete('tarifs/:id') @Roles(...ROLES_VENTE)
  supprimerTarif(@Param('id') id: string) { return this.service.supprimerTarif(id); }

  @Get('parametres') @ApiOperation({ summary: 'Coordonnées et mentions légales de la société' })
  parametres() { return this.service.parametres(); }

  @Put('parametres') @Roles(UserRole.ADMIN, UserRole.DIRECTEUR)
  modifierParametres(@Body() dto: ParametresSocieteDto) { return this.service.modifierParametres(dto); }
}

@Module({
  imports: [
    TypeOrmModule.forFeature([Devis, LigneDevis, Facture, LigneFacture, Reglement, TarifClient, ParametresSociete]),
    ExpeditionsModule,
  ],
  controllers: [VentesController, DevisController, FacturesController],
  providers: [VentesService, DevisService, FacturesService],
})
export class VentesModule {}
