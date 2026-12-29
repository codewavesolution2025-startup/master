import {
  Controller, Get, Post, Put, Delete, Param, Body, Query, UseGuards,
  Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsOptional, IsString, IsNumber, IsDateString, MaxLength, Min, Max, IsInt,
  IsArray, ValidateNested, ArrayMaxSize,
} from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import { Devis, LigneDevis, ParametresSociete } from '../database/entities/vente.entity';
import { CommandeClient, LigneCommandeClient } from '../database/entities/expedition.entity';
import { StatutCommandeClient, UserRole } from '../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../common/validators/is-uuid';
import { VentesCommunService, libelleStatut, totauxDocument, montantLigneHt, aujourdhui, ajouterJours } from './ventes-commun';

export const ROLES_VENTE = [UserRole.ADMIN, UserRole.DIRECTEUR, UserRole.COMMERCIAL, UserRole.LOGISTICIEN];
const MODIFIABLES = ['BROUILLON', 'ENVOYE'];

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class LigneVenteDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false, description: 'Prix proposé (tarifs) si absent' }) @IsOptional() @IsNumber() @Min(0) prixUnitaire?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) remisePct?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) tauxTva?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(200) designation?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() @Min(0) delaiJours?: number;
}

export class CreerDevisDto {
  @ApiProperty() @IsUuid() clientId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateValidite?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(60) refClient?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() conditions?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() notes?: string;
  @ApiProperty({ required: false, type: [LigneVenteDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LigneVenteDto)
  lignes?: LigneVenteDto[];
}

export class ModifierDevisDto {
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateValidite?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(60) refClient?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() conditions?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() notes?: string;
}

export class RefuserDevisDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(200) motif?: string;
}

export class TransformerDevisDto {
  @ApiProperty({ required: false, description: 'Site d\'expédition' }) @IsOptional() @IsUuid() siteId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateLivraisonPrev?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(60) refClient?: string;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class DevisService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly commun: VentesCommunService,
  ) {}

  private verifierId(id: string) {
    if (!UUID_PG_REGEX.test(id)) throw new BadRequestException('Identifiant invalide');
  }

  /** Les devis envoyés dont la date de validité est dépassée passent EXPIRE */
  private async expirer() {
    await this.dataSource.query(
      `UPDATE devis SET statut = 'EXPIRE', updated_at = now() WHERE statut = 'ENVOYE' AND date_validite < $1::date`,
      [aujourdhui()]);
  }

  async lister(f: { statut?: string; clientId?: string; recherche?: string }) {
    await this.expirer();
    const qb = this.dataSource.getRepository(Devis).createQueryBuilder('d')
      .leftJoinAndSelect('d.client', 'client')
      .leftJoinAndSelect('d.commande', 'commande')
      .orderBy('d.createdAt', 'DESC')
      .take(500);
    if (f.statut) qb.andWhere('d.statut = :statut', { statut: f.statut });
    if (f.clientId) qb.andWhere('d.client_id = :c', { c: f.clientId });
    if (f.recherche) qb.andWhere('(d.reference ILIKE :r OR client.raison_sociale ILIKE :r OR d.ref_client ILIKE :r)', { r: `%${f.recherche}%` });
    return qb.getMany();
  }

  async trouver(id: string, em: EntityManager = this.dataSource.manager) {
    this.verifierId(id);
    const d = await em.findOne(Devis, {
      where: { id }, relations: ['client', 'commande', 'lignes', 'lignes.article'],
      order: { lignes: { numLigne: 'ASC' } } as any,
    });
    if (!d) throw new NotFoundException('Devis introuvable');
    const totaux = totauxDocument(d.lignes.map((l) => ({ ...l, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));
    return {
      ...d,
      lignes: d.lignes.map((l) => ({ ...l, montantHt: montantLigneHt(l.quantite, l.prixUnitaire, l.remisePct) })),
      ventilationTva: totaux.ventilation,
    };
  }

  async creer(dto: CreerDevisDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const [client] = await em.query('SELECT id FROM clients WHERE id = $1', [dto.clientId]);
      if (!client) throw new NotFoundException('Client introuvable');
      const params = await em.findOne(ParametresSociete, { where: { id: 1 } });
      const date = aujourdhui();
      const devis = await em.save(Devis, em.create(Devis, {
        reference: await this.commun.prochainNumero(em, 'DV'),
        clientId: dto.clientId,
        dateDevis: date,
        dateValidite: dto.dateValidite ?? ajouterJours(date, params?.validiteDevisJours ?? 30),
        refClient: dto.refClient, conditions: dto.conditions, notes: dto.notes,
        createdBy: userId,
      }));
      for (const l of dto.lignes ?? []) await this.insererLigne(em, devis, l);
      await this.recalculer(em, devis.id);
      return this.trouver(devis.id, em);
    });
  }

  async modifier(id: string, dto: ModifierDevisDto) {
    return this.dataSource.transaction(async (em) => {
      const d = await this.charger(em, id, true);
      await em.update(Devis, id, { ...dto });
      return this.trouver(d.id, em);
    });
  }

  async ajouterLigne(id: string, dto: LigneVenteDto) {
    return this.dataSource.transaction(async (em) => {
      const d = await this.charger(em, id, true);
      await this.insererLigne(em, d, dto);
      await this.recalculer(em, id);
      return this.trouver(id, em);
    });
  }

  async modifierLigne(id: string, ligneId: string, dto: LigneVenteDto) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      const l = await em.findOne(LigneDevis, { where: { id: ligneId, devisId: id } });
      if (!l) throw new NotFoundException('Ligne introuvable');
      await em.update(LigneDevis, ligneId, {
        articleId: dto.articleId, quantite: dto.quantite,
        ...(dto.prixUnitaire !== undefined ? { prixUnitaire: dto.prixUnitaire } : {}),
        ...(dto.remisePct !== undefined ? { remisePct: dto.remisePct } : {}),
        ...(dto.tauxTva !== undefined ? { tauxTva: dto.tauxTva } : {}),
        ...(dto.designation !== undefined ? { designation: dto.designation } : {}),
        ...(dto.delaiJours !== undefined ? { delaiJours: dto.delaiJours } : {}),
      });
      await this.recalculer(em, id);
      return this.trouver(id, em);
    });
  }

  async supprimerLigne(id: string, ligneId: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      const r = await em.delete(LigneDevis, { id: ligneId, devisId: id });
      if (!r.affected) throw new NotFoundException('Ligne introuvable');
      await this.recalculer(em, id);
      return this.trouver(id, em);
    });
  }

  async envoyer(id: string) {
    return this.changer(id, ['BROUILLON', 'ENVOYE', 'EXPIRE'], 'ENVOYE', async (em, d) => {
      const n = await em.count(LigneDevis, { where: { devisId: d.id } });
      if (!n) throw new BadRequestException('Le devis ne contient aucune ligne');
      // Renvoyer un devis expiré le prolonge
      if (d.statut === 'EXPIRE' || (d.dateValidite && d.dateValidite < aujourdhui())) {
        const params = await em.findOne(ParametresSociete, { where: { id: 1 } });
        await em.update(Devis, d.id, { dateValidite: ajouterJours(aujourdhui(), params?.validiteDevisJours ?? 30) });
      }
    });
  }

  async accepter(id: string) {
    return this.changer(id, ['ENVOYE', 'BROUILLON'], 'ACCEPTE');
  }

  async refuser(id: string, dto: RefuserDevisDto) {
    return this.changer(id, ['ENVOYE', 'BROUILLON', 'ACCEPTE', 'EXPIRE'], 'REFUSE', async (em, d) => {
      await em.update(Devis, d.id, { motifRefus: dto.motif ?? null });
    });
  }

  /** Crée la commande client à partir du devis (lignes, prix, remises et TVA repris à l'identique) */
  async transformer(id: string, dto: TransformerDevisDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const d = await this.charger(em, id);
      if (!['ENVOYE', 'ACCEPTE', 'BROUILLON'].includes(d.statut)) {
        throw new BadRequestException(`Devis ${libelleStatut(d.statut)} : transformation impossible`);
      }
      const lignes = await em.find(LigneDevis, { where: { devisId: id }, order: { numLigne: 'ASC' } });
      if (!lignes.length) throw new BadRequestException('Le devis ne contient aucune ligne');
      if (dto.siteId) {
        const [s] = await em.query('SELECT id FROM sites WHERE id = $1', [dto.siteId]);
        if (!s) throw new NotFoundException('Site introuvable');
      }

      const cc = await em.save(CommandeClient, em.create(CommandeClient, {
        reference: await this.commun.prochainNumero(em, 'CC'),
        clientId: d.clientId,
        refClient: dto.refClient ?? d.refClient,
        statut: StatutCommandeClient.VALIDEE,
        dateLivraisonPrev: dto.dateLivraisonPrev ? new Date(dto.dateLivraisonPrev) : undefined,
        siteId: dto.siteId,
        devisId: d.id,
        notes: d.notes,
        createdBy: userId,
      }));
      let n = 0;
      for (const l of lignes) {
        n += 10;
        await em.insert(LigneCommandeClient, {
          commandeId: cc.id, numLigne: n, articleId: l.articleId,
          quantiteCommandee: l.quantite, prixUnitaire: l.prixUnitaire,
          remisePct: l.remisePct, tauxTva: l.tauxTva,
          dateLivrSouhaitee: l.delaiJours != null ? new Date(ajouterJours(aujourdhui(), l.delaiJours)) : undefined,
        });
      }
      const t = totauxDocument(lignes.map((l) => ({ quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));
      await em.update(CommandeClient, cc.id, { montantHt: t.ht, montantTva: t.tva, montantTtc: t.ttc });
      await em.update(Devis, id, { statut: 'TRANSFORME', commandeId: cc.id });
      return { devis: await this.trouver(id, em), commande: { id: cc.id, reference: cc.reference } };
    });
  }

  /** Nouveau devis brouillon, mêmes lignes (prix recalculés aux tarifs du jour si demandé) */
  async dupliquer(id: string, userId: string) {
    const d = await this.trouver(id);
    return this.creer({
      clientId: d.clientId, refClient: d.refClient, conditions: d.conditions, notes: d.notes,
      lignes: d.lignes.map((l) => ({
        articleId: l.articleId, quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire),
        remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva), designation: l.designation,
        delaiJours: l.delaiJours ?? undefined,
      })),
    }, userId);
  }

  async supprimer(id: string) {
    return this.dataSource.transaction(async (em) => {
      const d = await this.charger(em, id);
      if (d.statut !== 'BROUILLON') throw new BadRequestException('Seul un devis brouillon peut être supprimé');
      await em.delete(Devis, id);
      return { ok: true };
    });
  }

  // ── Interne ────────────────────────────────────────────────────────────────
  private async charger(em: EntityManager, id: string, modifiable = false) {
    this.verifierId(id);
    const d = await em.findOne(Devis, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!d) throw new NotFoundException('Devis introuvable');
    if (modifiable && !MODIFIABLES.includes(d.statut)) {
      throw new BadRequestException(`Devis ${libelleStatut(d.statut)} : il n'est plus modifiable`);
    }
    return d;
  }

  private async changer(
    id: string, depuis: string[], vers: Devis['statut'],
    avant?: (em: EntityManager, d: Devis) => Promise<void>,
  ) {
    return this.dataSource.transaction(async (em) => {
      const d = await this.charger(em, id);
      if (!depuis.includes(d.statut)) throw new BadRequestException(`Devis ${libelleStatut(d.statut)} : action impossible`);
      if (avant) await avant(em, d);
      await em.update(Devis, id, { statut: vers });
      return this.trouver(id, em);
    });
  }

  private async insererLigne(em: EntityManager, d: Devis, l: LigneVenteDto) {
    await this.commun.verifierVendable(l.articleId, em);
    const prix = await this.commun.prixPropose(l.articleId, d.clientId, l.quantite, em);
    const [{ max }] = await em.query('SELECT COALESCE(MAX(num_ligne), 0) AS max FROM lignes_devis WHERE devis_id = $1', [d.id]);
    await em.insert(LigneDevis, {
      devisId: d.id, numLigne: Number(max) + 10, articleId: l.articleId,
      designation: l.designation ?? prix.designation,
      quantite: l.quantite,
      prixUnitaire: l.prixUnitaire ?? prix.prixUnitaire,
      remisePct: l.remisePct ?? prix.remisePct,
      tauxTva: l.tauxTva ?? prix.tauxTva,
      delaiJours: l.delaiJours ?? null,
    });
  }

  private async recalculer(em: EntityManager, id: string) {
    const lignes = await em.find(LigneDevis, { where: { devisId: id } });
    const t = totauxDocument(lignes.map((l) => ({ quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));
    await em.update(Devis, id, { montantHt: t.ht, montantTva: t.tva, montantTtc: t.ttc });
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('ventes')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('devis')
export class DevisController {
  constructor(private readonly service: DevisService) {}

  @Get()
  @ApiQuery({ name: 'statut', required: false }) @ApiQuery({ name: 'clientId', required: false }) @ApiQuery({ name: 'recherche', required: false })
  @ApiOperation({ summary: 'Liste des devis (les devis envoyés périmés passent « expiré »)' })
  lister(@Query('statut') statut?: string, @Query('clientId') clientId?: string, @Query('recherche') recherche?: string) {
    return this.service.lister({ statut, clientId, recherche });
  }

  @Get(':id') @ApiOperation({ summary: 'Détail d\'un devis' })
  trouver(@Param('id') id: string) { return this.service.trouver(id); }

  @Post() @Roles(...ROLES_VENTE) @ApiOperation({ summary: 'Créer un devis (lignes facultatives, prix proposés par les tarifs)' })
  creer(@Body() dto: CreerDevisDto, @CurrentUser() u: JwtUser) { return this.service.creer(dto, u.id); }

  @Put(':id') @Roles(...ROLES_VENTE)
  modifier(@Param('id') id: string, @Body() dto: ModifierDevisDto) { return this.service.modifier(id, dto); }

  @Delete(':id') @Roles(...ROLES_VENTE) @ApiOperation({ summary: 'Supprimer un devis brouillon' })
  supprimer(@Param('id') id: string) { return this.service.supprimer(id); }

  @Post(':id/lignes') @Roles(...ROLES_VENTE)
  ajouterLigne(@Param('id') id: string, @Body() dto: LigneVenteDto) { return this.service.ajouterLigne(id, dto); }

  @Put(':id/lignes/:ligneId') @Roles(...ROLES_VENTE)
  modifierLigne(@Param('id') id: string, @Param('ligneId') ligneId: string, @Body() dto: LigneVenteDto) {
    return this.service.modifierLigne(id, ligneId, dto);
  }

  @Delete(':id/lignes/:ligneId') @Roles(...ROLES_VENTE)
  supprimerLigne(@Param('id') id: string, @Param('ligneId') ligneId: string) { return this.service.supprimerLigne(id, ligneId); }

  @Put(':id/envoyer') @Roles(...ROLES_VENTE) @ApiOperation({ summary: 'Marquer le devis comme envoyé au client' })
  envoyer(@Param('id') id: string) { return this.service.envoyer(id); }

  @Put(':id/accepter') @Roles(...ROLES_VENTE)
  accepter(@Param('id') id: string) { return this.service.accepter(id); }

  @Put(':id/refuser') @Roles(...ROLES_VENTE)
  refuser(@Param('id') id: string, @Body() dto: RefuserDevisDto) { return this.service.refuser(id, dto); }

  @Post(':id/transformer') @Roles(...ROLES_VENTE) @ApiOperation({ summary: 'Transformer le devis en commande client' })
  transformer(@Param('id') id: string, @Body() dto: TransformerDevisDto, @CurrentUser() u: JwtUser) {
    return this.service.transformer(id, dto, u.id);
  }

  @Post(':id/dupliquer') @Roles(...ROLES_VENTE)
  dupliquer(@Param('id') id: string, @CurrentUser() u: JwtUser) { return this.service.dupliquer(id, u.id); }
}
