import {
  Controller, Get, Post, Put, Delete, Param, Body, UseGuards, Query,
  Module, Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery, ApiProperty } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Type } from 'class-transformer';
import {
  IsNumber, IsOptional, IsString, IsDateString, Min, Max, MaxLength,
  IsArray, ArrayMaxSize, ValidateNested,
} from 'class-validator';
import {
  CommandeClient, LigneCommandeClient, BonLivraison, LigneBl,
} from '../database/entities/expedition.entity';
import { Lot, MouvementStock } from '../database/entities/stock.entity';
import { StatutCommandeClient, MouvementType, UserRole } from '../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../common/validators/is-uuid';
import { VentesCommunService, totauxDocument, montantLigneHt, libelleStatut } from '../ventes/ventes-commun';

// ═══════════════════════════════════════════════════════════════════════════
// Commandes clients et bons de livraison
//  - prix proposés par les tarifs, remises, TVA, totaux HT / TVA / TTC
//  - BL préparé depuis la commande : contrôle du stock du site, lots, reliquats
//  - statut de la commande tenu à jour (partiellement expédiée, expédiée, livrée)
// ═══════════════════════════════════════════════════════════════════════════

const ROLES_CMD = [UserRole.ADMIN, UserRole.DIRECTEUR, UserRole.COMMERCIAL, UserRole.LOGISTICIEN, UserRole.RESP_ACHATS];
const ROLES_BL = [UserRole.ADMIN, UserRole.DIRECTEUR, UserRole.LOGISTICIEN, UserRole.GEST_STOCK];
/** Commande dont les lignes ne peuvent plus être modifiées */
const FIGEES: string[] = ['EXPEDIEE', 'LIVREE', 'FACTUREE', 'CLOSE', 'ANNULEE'];

const verifierId = (id: string, quoi = 'Identifiant') => {
  if (!UUID_PG_REGEX.test(id)) throw new BadRequestException(`${quoi} invalide`);
};

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class CreateLigneCommandeClientDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantiteCommandee: number;
  @ApiProperty({ required: false, description: 'Prix proposé par les tarifs si absent' })
  @IsOptional() @IsNumber() @Min(0) prixUnitaire?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) remisePct?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) tauxTva?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateLivrSouhaitee?: string;
}

export class CreateCommandeClientDto {
  @ApiProperty() @IsUuid() clientId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(60) refClient?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateLivraisonPrev?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() adresseLivraison?: string;
  @ApiProperty({ required: false, description: 'Site d\'expédition' }) @IsOptional() @IsUuid() siteId?: string;
  @ApiProperty({ required: false, default: 'EUR' }) @IsOptional() @IsString() @MaxLength(3) devise?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(10) incoterm?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() notes?: string;
  @ApiProperty({ required: false, type: [CreateLigneCommandeClientDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => CreateLigneCommandeClientDto)
  lignes?: CreateLigneCommandeClientDto[];
}

export class ModifierCommandeClientDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(60) refClient?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateLivraisonPrev?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateLivraisonConf?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() adresseLivraison?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() siteId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(10) incoterm?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() notes?: string;
}

export class LigneBlSaisieDto {
  @ApiProperty() @IsUuid() ligneCommandeId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() lotId?: string;
}

export class CreateBonLivraisonDto {
  @ApiProperty() @IsUuid() commandeId: string;
  @ApiProperty({ required: false, description: 'Site d\'expédition (sinon celui de la commande)' }) @IsOptional() @IsUuid() siteId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(100) transporteur?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(80) numeroTracking?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) poidsTotalKg?: number;
  @ApiProperty({ required: false, default: 1 }) @IsOptional() @IsNumber() @Min(1) nbColis?: number;
  @ApiProperty({ required: false, type: [LigneBlSaisieDto], description: 'Lignes à livrer (reliquats de la commande)' })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LigneBlSaisieDto)
  lignes?: LigneBlSaisieDto[];
}

export class CreateLigneBlDto {
  @ApiProperty({ required: false, description: 'Ligne de commande livrée (recommandé)' }) @IsOptional() @IsUuid() ligneCommandeId?: string;
  @ApiProperty({ required: false, description: 'Obligatoire sans ligneCommandeId' }) @IsOptional() @IsUuid() articleId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() lotId?: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() siteId?: string;
}

export class ModifierBlDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(100) transporteur?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(80) numeroTracking?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) poidsTotalKg?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(1) nbColis?: number;
}

// ── Service ───────────────────────────────────────────────────────────────────
@Injectable()
export class ExpeditionsService {
  constructor(
    @InjectRepository(CommandeClient) private readonly ccRepo: Repository<CommandeClient>,
    @InjectRepository(BonLivraison) private readonly blRepo: Repository<BonLivraison>,
    private readonly dataSource: DataSource,
    private readonly commun: VentesCommunService,
  ) {}

  // ── Commandes clients ──────────────────────────────────────────────────────
  async findAllCC(filters: { clientId?: string; statut?: string; page?: number; recherche?: string; enCours?: boolean }) {
    const page = Number(filters.page) || 1;
    const qb = this.ccRepo.createQueryBuilder('cc')
      .leftJoinAndSelect('cc.client', 'client')
      .leftJoinAndSelect('cc.lignes', 'lignes')
      .leftJoinAndSelect('cc.site', 'site')
      .where('1=1');
    if (filters.clientId) qb.andWhere('cc.client_id = :clientId', { clientId: filters.clientId });
    if (filters.statut) qb.andWhere('cc.statut = :statut', { statut: filters.statut });
    if (filters.enCours) qb.andWhere(`cc.statut NOT IN ('LIVREE','FACTUREE','CLOSE','ANNULEE')`);
    if (filters.recherche) qb.andWhere('(cc.reference ILIKE :r OR cc.ref_client ILIKE :r OR client.raison_sociale ILIKE :r)', { r: `%${filters.recherche}%` });
    const [data, total] = await qb.orderBy('cc.createdAt', 'DESC').skip((page - 1) * 50).take(50).getManyAndCount();
    return { data, total, page };
  }

  async findOneCC(id: string, em: EntityManager = this.dataSource.manager) {
    verifierId(id);
    const cc = await em.findOne(CommandeClient, {
      where: { id },
      relations: ['client', 'site', 'lignes', 'lignes.article', 'bonsLivraison'],
    });
    if (!cc) throw new NotFoundException('Commande client introuvable');
    cc.lignes.sort((a, b) => a.numLigne - b.numLigne);
    cc.bonsLivraison.sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));

    // Quantités livrées (BL expédiés / livrés) et facturées par ligne
    const suivi: any[] = await em.query(`
      SELECT l.id,
             COALESCE((SELECT SUM(lb.quantite) FROM lignes_bl lb JOIN bons_livraison b ON b.id = lb.bl_id
                       WHERE lb.ligne_commande_id = l.id AND b.statut IN ('EXPEDIE','LIVRE')), 0) AS expediee,
             COALESCE((SELECT SUM(lf.quantite)
                       FROM lignes_facture lf JOIN factures f ON f.id = lf.facture_id
                       WHERE lf.ligne_commande_id = l.id AND f.type = 'FACTURE' AND f.statut <> 'ANNULEE'), 0) AS facturee
      FROM lignes_commande_client l WHERE l.commande_id = $1
    `, [id]);
    const parLigne = new Map(suivi.map((s) => [s.id, s]));
    const factures = await em.query(`
      SELECT id, reference, type, statut, date_facture::text AS date_facture, montant_ttc, montant_regle FROM factures
      WHERE commande_id = $1 ORDER BY created_at
    `, [id]);
    const devis = cc.devisId ? (await em.query('SELECT id, reference FROM devis WHERE id = $1', [cc.devisId]))[0] : null;
    const t = totauxDocument(cc.lignes.map((l) => ({ quantite: Number(l.quantiteCommandee), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));

    return {
      ...cc,
      devis,
      factures,
      ventilationTva: t.ventilation,
      lignes: cc.lignes.map((l) => ({
        ...l,
        montantHt: montantLigneHt(l.quantiteCommandee, l.prixUnitaire, l.remisePct),
        quantitePreparee: Number(l.quantiteExpediee),
        quantiteExpedieeReelle: Number(parLigne.get(l.id)?.expediee ?? 0),
        quantiteFacturee: Number(parLigne.get(l.id)?.facturee ?? 0),
        resteALivrer: Math.max(0, Number(l.quantiteCommandee) - Number(l.quantiteExpediee)),
      })),
    };
  }

  async createCC(dto: CreateCommandeClientDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const [client] = await em.query('SELECT id FROM clients WHERE id = $1', [dto.clientId]);
      if (!client) throw new NotFoundException('Client introuvable');
      if (dto.siteId) await this.verifierSite(em, dto.siteId);
      const { lignes, ...entete } = dto;
      const cc = await em.save(CommandeClient, em.create(CommandeClient, {
        ...entete,
        reference: await this.commun.prochainNumero(em, 'CC'),
        statut: StatutCommandeClient.RECUE,
        createdBy: userId,
        dateLivraisonPrev: dto.dateLivraisonPrev ? new Date(dto.dateLivraisonPrev) : undefined,
      }));
      for (const l of lignes ?? []) await this.insererLigneCC(em, cc, l);
      await this.recalculerCC(em, cc.id);
      return this.findOneCC(cc.id, em);
    });
  }

  async modifierCC(id: string, dto: ModifierCommandeClientDto) {
    return this.dataSource.transaction(async (em) => {
      const cc = await this.chargerCC(em, id);
      if (['CLOSE', 'ANNULEE'].includes(cc.statut)) throw new BadRequestException('Commande close ou annulée');
      if (dto.siteId) await this.verifierSite(em, dto.siteId);
      await em.update(CommandeClient, id, {
        ...dto,
        dateLivraisonPrev: dto.dateLivraisonPrev ? new Date(dto.dateLivraisonPrev) : undefined,
        dateLivraisonConf: dto.dateLivraisonConf ? new Date(dto.dateLivraisonConf) : undefined,
      });
      return this.findOneCC(id, em);
    });
  }

  async addLigneCC(ccId: string, dto: CreateLigneCommandeClientDto) {
    return this.dataSource.transaction(async (em) => {
      const cc = await this.chargerCC(em, ccId);
      if (FIGEES.includes(cc.statut)) throw new BadRequestException(`Commande ${libelleStatut(cc.statut)} : ajout de ligne impossible`);
      await this.insererLigneCC(em, cc, dto);
      await this.recalculerCC(em, ccId);
      return this.findOneCC(ccId, em);
    });
  }

  async modifierLigneCC(ccId: string, ligneId: string, dto: CreateLigneCommandeClientDto) {
    return this.dataSource.transaction(async (em) => {
      const cc = await this.chargerCC(em, ccId);
      if (FIGEES.includes(cc.statut)) throw new BadRequestException(`Commande ${libelleStatut(cc.statut)} : modification impossible`);
      const l = await em.findOne(LigneCommandeClient, { where: { id: ligneId, commandeId: ccId } });
      if (!l) throw new NotFoundException('Ligne introuvable');
      if (Number(l.quantiteExpediee) > 0 && dto.articleId !== l.articleId) {
        throw new BadRequestException('Ligne déjà livrée en partie : l\'article ne peut plus changer');
      }
      if (dto.quantiteCommandee < Number(l.quantiteExpediee)) {
        throw new BadRequestException(`Quantité inférieure à la quantité déjà préparée (${Number(l.quantiteExpediee)})`);
      }
      await em.update(LigneCommandeClient, ligneId, {
        articleId: dto.articleId, quantiteCommandee: dto.quantiteCommandee,
        ...(dto.prixUnitaire !== undefined ? { prixUnitaire: dto.prixUnitaire } : {}),
        ...(dto.remisePct !== undefined ? { remisePct: dto.remisePct } : {}),
        ...(dto.tauxTva !== undefined ? { tauxTva: dto.tauxTva } : {}),
        ...(dto.dateLivrSouhaitee ? { dateLivrSouhaitee: new Date(dto.dateLivrSouhaitee) } : {}),
      });
      await this.recalculerCC(em, ccId);
      return this.findOneCC(ccId, em);
    });
  }

  async supprimerLigneCC(ccId: string, ligneId: string) {
    return this.dataSource.transaction(async (em) => {
      const cc = await this.chargerCC(em, ccId);
      if (FIGEES.includes(cc.statut)) throw new BadRequestException(`Commande ${libelleStatut(cc.statut)} : suppression impossible`);
      const l = await em.findOne(LigneCommandeClient, { where: { id: ligneId, commandeId: ccId } });
      if (!l) throw new NotFoundException('Ligne introuvable');
      if (Number(l.quantiteExpediee) > 0) throw new BadRequestException('Ligne déjà préparée ou livrée : suppression impossible');
      await em.delete(LigneCommandeClient, ligneId);
      await this.recalculerCC(em, ccId);
      return this.findOneCC(ccId, em);
    });
  }

  /** Changements de statut manuels autorisés : validation, annulation (rien de livré), clôture */
  async changerStatutCC(id: string, statut: StatutCommandeClient) {
    return this.dataSource.transaction(async (em) => {
      const cc = await this.chargerCC(em, id);
      const manuels: string[] = ['RECUE', 'VALIDEE', 'PLANIFIEE', 'ANNULEE', 'CLOSE'];
      if (!manuels.includes(statut)) {
        throw new BadRequestException('Ce statut est mis à jour automatiquement par les livraisons et la facturation');
      }
      if (statut === 'ANNULEE') {
        const [{ n }] = await em.query(`
          SELECT count(*)::int AS n FROM lignes_bl lb JOIN bons_livraison b ON b.id = lb.bl_id WHERE b.commande_id = $1
        `, [id]);
        if (n > 0) throw new BadRequestException('Des marchandises ont déjà été préparées : annulation impossible');
      }
      if (['CLOSE', 'ANNULEE'].includes(cc.statut) && statut !== cc.statut) {
        throw new BadRequestException(`Commande ${libelleStatut(cc.statut)} : statut définitif`);
      }
      await em.update(CommandeClient, id, { statut });
      return this.findOneCC(id, em);
    });
  }

  // ── Bons de livraison ──────────────────────────────────────────────────────
  async findAllBL(f: { commandeId?: string; statut?: string } = {}) {
    const qb = this.blRepo.createQueryBuilder('bl')
      .leftJoinAndSelect('bl.commande', 'commande')
      .leftJoinAndSelect('commande.client', 'client')
      .leftJoinAndSelect('bl.lignes', 'lignes')
      .leftJoinAndSelect('lignes.article', 'article')
      .leftJoinAndSelect('lignes.lot', 'lot')
      .where('1=1');
    if (f.commandeId) qb.andWhere('bl.commande_id = :commandeId', { commandeId: f.commandeId });
    if (f.statut) qb.andWhere('bl.statut = :statut', { statut: f.statut });
    const bls = await qb.orderBy('bl.createdAt', 'DESC').take(500).getMany();
    const facturees: { bl_id: string }[] = await this.dataSource.query(`
      SELECT DISTINCT lb.bl_id FROM lignes_facture lf JOIN lignes_bl lb ON lb.id = lf.ligne_bl_id
    `);
    const set = new Set(facturees.map((x) => x.bl_id));
    return bls.map((b) => ({ ...b, facture: set.has(b.id) }));
  }

  async findOneBL(id: string, em: EntityManager = this.dataSource.manager) {
    verifierId(id);
    const bl = await em.findOne(BonLivraison, {
      where: { id },
      relations: ['commande', 'commande.client', 'commande.site', 'lignes', 'lignes.article', 'lignes.lot', 'lignes.ligneCommande'],
    });
    if (!bl) throw new NotFoundException('Bon de livraison introuvable');
    const factures = await em.query(`
      SELECT DISTINCT f.id, f.reference, f.statut FROM lignes_facture lf
      JOIN factures f ON f.id = lf.facture_id JOIN lignes_bl lb ON lb.id = lf.ligne_bl_id
      WHERE lb.bl_id = $1
    `, [id]);
    return { ...bl, factures };
  }

  /** Reliquats de la commande, avec le stock disponible par lot sur le site d'expédition */
  async aLivrer(commandeId: string, siteId?: string) {
    const cc = await this.findOneCC(commandeId);
    const site = siteId ?? cc.siteId;
    const lignes = cc.lignes.filter((l) => l.resteALivrer > 0);
    const res = [];
    for (const l of lignes) {
      const stock = site ? await this.dataSource.query(`
        SELECT m.lot_id, lo.numero AS lot_numero, lo.date_dluo::text AS date_dluo,
               SUM(m.quantite * m.sens) FILTER (WHERE m.type_mouvement <> 'RESERVATION') AS disponible
        FROM mouvements_stock m LEFT JOIN lots lo ON lo.id = m.lot_id
        WHERE m.article_id = $1 AND m.site_id = $2
        GROUP BY m.lot_id, lo.numero, lo.date_dluo
        HAVING SUM(m.quantite * m.sens) FILTER (WHERE m.type_mouvement <> 'RESERVATION') > 0
        ORDER BY lo.date_dluo NULLS LAST, lo.numero NULLS FIRST
      `, [l.articleId, site]) : [];
      res.push({
        ligneCommandeId: l.id, numLigne: l.numLigne,
        article: { id: l.article.id, reference: l.article.reference, designation: l.article.designation, gestionParLot: l.article.gestionParLot, uniteMesure: l.article.uniteMesure },
        quantiteCommandee: Number(l.quantiteCommandee), dejaPreparee: l.quantitePreparee, reste: l.resteALivrer,
        stock: stock.map((s: any) => ({ lotId: s.lot_id, lot: s.lot_numero, dateDluo: s.date_dluo, disponible: Number(s.disponible) })),
        stockTotal: stock.reduce((s: number, x: any) => s + Number(x.disponible), 0),
      });
    }
    return { commande: { id: cc.id, reference: cc.reference, client: cc.client, siteId: site }, lignes: res };
  }

  async createBL(dto: CreateBonLivraisonDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const cc = await this.chargerCC(em, dto.commandeId);
      if (['ANNULEE', 'CLOSE'].includes(cc.statut)) throw new BadRequestException(`Commande ${libelleStatut(cc.statut)}`);
      const siteId = dto.siteId ?? cc.siteId;
      if (dto.siteId) await this.verifierSite(em, dto.siteId);
      if (!cc.siteId && dto.siteId) await em.update(CommandeClient, cc.id, { siteId: dto.siteId });

      const { lignes, siteId: _s, ...entete } = dto;
      const bl = await em.save(BonLivraison, em.create(BonLivraison, {
        ...entete,
        reference: await this.commun.prochainNumero(em, 'BL'),
        statut: 'PREPARE',
        createdBy: userId,
      }));
      for (const l of lignes ?? []) {
        await this.insererLigneBl(em, bl, cc, { ligneCommandeId: l.ligneCommandeId, quantite: l.quantite, lotId: l.lotId, siteId }, userId);
      }
      if (lignes?.length) await this.majStatutCommande(em, cc.id);
      return this.findOneBL(bl.id, em);
    });
  }

  async modifierBL(id: string, dto: ModifierBlDto) {
    verifierId(id);
    const bl = await this.blRepo.findOne({ where: { id } });
    if (!bl) throw new NotFoundException('Bon de livraison introuvable');
    if (bl.statut === 'LIVRE') throw new BadRequestException('BL déjà livré');
    await this.blRepo.update(id, dto);
    return this.findOneBL(id);
  }

  /** US-073 : ligne de BL avec traçabilité lot, sortie de stock immédiate */
  async addLigneBL(blId: string, dto: CreateLigneBlDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const bl = await this.chargerBL(em, blId);
      if (bl.statut !== 'PREPARE') throw new BadRequestException('BL déjà expédié : ajout de ligne impossible');
      const cc = await this.chargerCC(em, bl.commandeId);
      await this.insererLigneBl(em, bl, cc, dto, userId);
      await this.majStatutCommande(em, cc.id);
      return this.findOneBL(blId, em);
    });
  }

  /** Retire une ligne d'un BL non expédié : le stock est remis sur le site */
  async supprimerLigneBL(blId: string, ligneId: string, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const bl = await this.chargerBL(em, blId);
      if (bl.statut !== 'PREPARE') throw new BadRequestException('BL déjà expédié : utiliser un retour client');
      const l = await em.findOne(LigneBl, { where: { id: ligneId, blId } });
      if (!l) throw new NotFoundException('Ligne introuvable');
      const [fac] = await em.query('SELECT 1 FROM lignes_facture WHERE ligne_bl_id = $1', [ligneId]);
      if (fac) throw new BadRequestException('Ligne déjà facturée');

      if (l.mouvementId) {
        const [mvt] = await em.query('SELECT site_id FROM mouvements_stock WHERE id = $1', [l.mouvementId]);
        if (mvt) {
          await em.insert(MouvementStock, {
            articleId: l.articleId, lotId: l.lotId, siteId: mvt.site_id,
            typeMouvement: MouvementType.ENTREE_AJUSTEMENT, quantite: l.quantite, sens: 1,
            origineType: 'ANNULATION_BL', origineId: bl.id,
            commentaire: `Retrait de ligne du ${bl.reference}`, createdBy: userId,
          } as any);
        }
      }
      await em.delete(LigneBl, ligneId);
      if (l.ligneCommandeId) {
        await em.query(
          `UPDATE lignes_commande_client SET quantite_expediee = GREATEST(0, quantite_expediee - $2) WHERE id = $1`,
          [l.ligneCommandeId, l.quantite]);
      }
      await this.majStatutCommande(em, bl.commandeId);
      return this.findOneBL(blId, em);
    });
  }

  async expedier(blId: string) {
    return this.dataSource.transaction(async (em) => {
      const bl = await this.chargerBL(em, blId);
      if (bl.statut !== 'PREPARE') throw new BadRequestException('BL déjà expédié');
      const n = await em.count(LigneBl, { where: { blId } });
      if (!n) throw new BadRequestException('BL vide : ajouter au moins une ligne');
      await em.update(BonLivraison, blId, { statut: 'EXPEDIE', dateExpedition: new Date() });
      await this.majStatutCommande(em, bl.commandeId);
      return this.findOneBL(blId, em);
    });
  }

  async confirmerLivraison(blId: string, podUrl?: string) {
    return this.dataSource.transaction(async (em) => {
      const bl = await this.chargerBL(em, blId);
      if (bl.statut === 'PREPARE') throw new BadRequestException('BL pas encore expédié');
      await em.update(BonLivraison, blId, { statut: 'LIVRE', dateLivraison: new Date(), podUrl });
      await this.majStatutCommande(em, bl.commandeId);
      return this.findOneBL(blId, em);
    });
  }

  // ── Interne ────────────────────────────────────────────────────────────────
  private async chargerCC(em: EntityManager, id: string) {
    verifierId(id, 'Commande');
    const cc = await em.findOne(CommandeClient, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!cc) throw new NotFoundException('Commande client introuvable');
    return cc;
  }

  private async chargerBL(em: EntityManager, id: string) {
    verifierId(id, 'BL');
    const bl = await em.findOne(BonLivraison, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!bl) throw new NotFoundException('Bon de livraison introuvable');
    return bl;
  }

  private async verifierSite(em: EntityManager, siteId: string) {
    const [s] = await em.query('SELECT id FROM sites WHERE id = $1', [siteId]);
    if (!s) throw new NotFoundException('Site introuvable');
  }

  private async insererLigneCC(em: EntityManager, cc: CommandeClient, dto: CreateLigneCommandeClientDto) {
    await this.commun.verifierVendable(dto.articleId, em);
    const prix = await this.commun.prixPropose(dto.articleId, cc.clientId, dto.quantiteCommandee, em);
    const [{ max }] = await em.query(
      'SELECT COALESCE(MAX(num_ligne), 0) AS max FROM lignes_commande_client WHERE commande_id = $1', [cc.id]);
    await em.insert(LigneCommandeClient, {
      commandeId: cc.id, numLigne: Number(max) + 10, articleId: dto.articleId,
      quantiteCommandee: dto.quantiteCommandee,
      prixUnitaire: dto.prixUnitaire ?? prix.prixUnitaire,
      remisePct: dto.remisePct ?? prix.remisePct,
      tauxTva: dto.tauxTva ?? prix.tauxTva,
      dateLivrSouhaitee: dto.dateLivrSouhaitee ? new Date(dto.dateLivrSouhaitee) : undefined,
    });
  }

  private async recalculerCC(em: EntityManager, id: string) {
    const lignes = await em.find(LigneCommandeClient, { where: { commandeId: id } });
    const t = totauxDocument(lignes.map((l) => ({ quantite: Number(l.quantiteCommandee), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));
    await em.update(CommandeClient, id, { montantHt: t.ht, montantTva: t.tva, montantTtc: t.ttc });
  }

  /** Crée la ligne de BL et la sortie de stock, après contrôle du stock disponible du site */
  private async insererLigneBl(
    em: EntityManager, bl: BonLivraison, cc: CommandeClient,
    dto: { ligneCommandeId?: string; articleId?: string; lotId?: string; quantite: number; siteId?: string },
    userId: string,
  ) {
    let articleId = dto.articleId;
    let ligneCmd: LigneCommandeClient | null = null;
    if (dto.ligneCommandeId) {
      ligneCmd = await em.findOne(LigneCommandeClient, { where: { id: dto.ligneCommandeId, commandeId: cc.id }, lock: { mode: 'pessimistic_write' } });
      if (!ligneCmd) throw new NotFoundException('Ligne de commande introuvable sur cette commande');
      if (articleId && articleId !== ligneCmd.articleId) throw new BadRequestException('Article différent de la ligne de commande');
      articleId = ligneCmd.articleId;
      const reste = Number(ligneCmd.quantiteCommandee) - Number(ligneCmd.quantiteExpediee);
      if (dto.quantite > reste + 1e-9) {
        throw new BadRequestException(`Ligne ${ligneCmd.numLigne} : ${dto.quantite} demandé, reste à livrer ${reste}`);
      }
    }
    if (!articleId) throw new BadRequestException('Article ou ligne de commande obligatoire');

    const siteId = dto.siteId ?? cc.siteId;
    if (!siteId) throw new BadRequestException('Choisir le site d\'expédition de la commande');

    const [article] = await em.query('SELECT reference, gestion_par_lot, cump FROM articles WHERE id = $1', [articleId]);
    if (!article) throw new NotFoundException('Article introuvable');
    if (article.gestion_par_lot && !dto.lotId) throw new BadRequestException(`${article.reference} est géré par lot : choisir le lot`);
    if (dto.lotId) {
      const lot = await em.findOne(Lot, { where: { id: dto.lotId } });
      if (!lot || lot.articleId !== articleId) throw new BadRequestException('Lot invalide pour cet article');
    }

    // Contrôle du stock physique (hors réservations) du site, verrouillé par article + site
    await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`stock:${articleId}:${siteId}`]);
    const [{ dispo }] = await em.query(`
      SELECT COALESCE(SUM(quantite * sens) FILTER (WHERE type_mouvement <> 'RESERVATION'), 0) AS dispo
      FROM mouvements_stock WHERE article_id = $1 AND site_id = $2 AND ($3::uuid IS NULL OR lot_id = $3)
    `, [articleId, siteId, dto.lotId ?? null]);
    if (Number(dispo) + 1e-9 < dto.quantite) {
      throw new BadRequestException(`Stock insuffisant pour ${article.reference}${dto.lotId ? ' (lot choisi)' : ''} : ${Number(dispo)} disponible, ${dto.quantite} demandé`);
    }

    const mvt = await em.save(MouvementStock, em.create(MouvementStock, {
      articleId, lotId: dto.lotId, siteId,
      typeMouvement: MouvementType.SORTIE_EXPEDITION,
      quantite: dto.quantite, sens: -1,
      prixUnitaire: Number(article.cump) || 0,
      origineType: 'BON_LIVRAISON', origineId: bl.id,
      commentaire: `${bl.reference} — ${cc.reference}`,
      createdBy: userId,
    } as any));

    await em.insert(LigneBl, {
      blId: bl.id, articleId, lotId: dto.lotId, quantite: dto.quantite,
      ligneCommandeId: ligneCmd?.id, mouvementId: (mvt as any).id,
    });

    if (ligneCmd) {
      await em.query(`
        UPDATE lignes_commande_client SET quantite_expediee = quantite_expediee + $2,
          statut_ligne = CASE WHEN quantite_expediee + $2 >= quantite_commandee THEN 'COMPLETE' ELSE 'PARTIELLE' END
        WHERE id = $1
      `, [ligneCmd.id, dto.quantite]);
    }
  }

  /**
   * Statut de la commande d'après ses livraisons :
   *  tout livré (BL livrés) → LIVREE ; tout expédié → EXPEDIEE ; une partie → PARTIELLEMENT_EXPEDIEE ;
   *  seulement préparé → EN_PREPARATION. Les statuts FACTUREE, CLOSE et ANNULEE ne sont pas touchés.
   */
  async majStatutCommande(em: EntityManager, commandeId: string) {
    const [cc] = await em.query('SELECT statut FROM commandes_clients WHERE id = $1', [commandeId]);
    if (!cc || ['FACTUREE', 'CLOSE', 'ANNULEE'].includes(cc.statut)) return;
    const [s] = await em.query(`
      SELECT
        COALESCE(SUM(l.quantite_commandee), 0) AS commande,
        COALESCE(SUM(l.quantite_expediee), 0) AS preparee,
        COALESCE(SUM((SELECT COALESCE(SUM(lb.quantite), 0) FROM lignes_bl lb JOIN bons_livraison b ON b.id = lb.bl_id
                       WHERE lb.ligne_commande_id = l.id AND b.statut IN ('EXPEDIE','LIVRE'))), 0) AS expediee,
        COALESCE(SUM((SELECT COALESCE(SUM(lb.quantite), 0) FROM lignes_bl lb JOIN bons_livraison b ON b.id = lb.bl_id
                       WHERE lb.ligne_commande_id = l.id AND b.statut = 'LIVRE')), 0) AS livree
      FROM lignes_commande_client l WHERE l.commande_id = $1
    `, [commandeId]);
    const [{ nbBl }] = await em.query(`SELECT count(*)::int AS "nbBl" FROM bons_livraison WHERE commande_id = $1`, [commandeId]);
    const c = Number(s.commande), p = Number(s.preparee), e = Number(s.expediee), l = Number(s.livree);

    let statut: string | null = null;
    if (c > 0 && l >= c) statut = 'LIVREE';
    else if (c > 0 && e >= c) statut = 'EXPEDIEE';
    else if (e > 0) statut = 'PARTIELLEMENT_EXPEDIEE';
    else if (p > 0 || nbBl > 0) statut = 'EN_PREPARATION';
    if (statut && statut !== cc.statut) await em.update(CommandeClient, commandeId, { statut: statut as StatutCommandeClient });
  }
}

// ── Controllers ───────────────────────────────────────────────────────────────
@ApiTags('ventes')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('commandes-clients')
export class CommandesClientsController {
  constructor(private readonly service: ExpeditionsService) {}

  @Get()
  @ApiOperation({ summary: 'Liste les commandes clients — US-070' })
  @ApiQuery({ name: 'clientId', required: false }) @ApiQuery({ name: 'statut', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number }) @ApiQuery({ name: 'recherche', required: false })
  @ApiQuery({ name: 'enCours', required: false, type: Boolean })
  findAll(
    @Query('clientId') clientId?: string, @Query('statut') statut?: string, @Query('page') page?: number,
    @Query('recherche') recherche?: string, @Query('enCours') enCours?: string,
  ) {
    return this.service.findAllCC({ clientId, statut, page, recherche, enCours: enCours === 'true' });
  }

  @Get(':id') @ApiOperation({ summary: 'Détail : lignes, livraisons, facturation' })
  findOne(@Param('id') id: string) { return this.service.findOneCC(id); }

  @Get(':id/a-livrer') @ApiOperation({ summary: 'Reliquats à livrer avec le stock disponible par lot' })
  @ApiQuery({ name: 'siteId', required: false })
  aLivrer(@Param('id') id: string, @Query('siteId') siteId?: string) { return this.service.aLivrer(id, siteId || undefined); }

  @Post() @Roles(...ROLES_CMD) @ApiOperation({ summary: 'Créer une commande client — US-070' })
  create(@Body() dto: CreateCommandeClientDto, @CurrentUser() user: JwtUser) { return this.service.createCC(dto, user.id); }

  @Put(':id') @Roles(...ROLES_CMD)
  modifier(@Param('id') id: string, @Body() dto: ModifierCommandeClientDto) { return this.service.modifierCC(id, dto); }

  @Post(':id/lignes') @Roles(...ROLES_CMD) @ApiOperation({ summary: 'Ajouter une ligne (prix proposé par les tarifs) — US-071' })
  addLigne(@Param('id') id: string, @Body() dto: CreateLigneCommandeClientDto) { return this.service.addLigneCC(id, dto); }

  @Put(':id/lignes/:ligneId') @Roles(...ROLES_CMD)
  modifierLigne(@Param('id') id: string, @Param('ligneId') ligneId: string, @Body() dto: CreateLigneCommandeClientDto) {
    return this.service.modifierLigneCC(id, ligneId, dto);
  }

  @Delete(':id/lignes/:ligneId') @Roles(...ROLES_CMD)
  supprimerLigne(@Param('id') id: string, @Param('ligneId') ligneId: string) { return this.service.supprimerLigneCC(id, ligneId); }

  @Put(':id/statut/:statut') @Roles(...ROLES_CMD) @ApiOperation({ summary: 'Valider, annuler ou clôturer une commande' })
  changerStatut(@Param('id') id: string, @Param('statut') statut: StatutCommandeClient) {
    return this.service.changerStatutCC(id, statut);
  }
}

@ApiTags('ventes')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('bons-livraison')
export class BonsLivraisonController {
  constructor(private readonly service: ExpeditionsService) {}

  @Get() @ApiOperation({ summary: 'Liste les bons de livraison — US-072' })
  @ApiQuery({ name: 'commandeId', required: false }) @ApiQuery({ name: 'statut', required: false })
  findAll(@Query('commandeId') commandeId?: string, @Query('statut') statut?: string) {
    return this.service.findAllBL({ commandeId, statut });
  }

  @Get(':id') findOne(@Param('id') id: string) { return this.service.findOneBL(id); }

  @Post() @Roles(...ROLES_BL) @ApiOperation({ summary: 'Créer un BL, avec ses lignes (reliquats de la commande) — US-072' })
  create(@Body() dto: CreateBonLivraisonDto, @CurrentUser() user: JwtUser) { return this.service.createBL(dto, user.id); }

  @Put(':id') @Roles(...ROLES_BL)
  modifier(@Param('id') id: string, @Body() dto: ModifierBlDto) { return this.service.modifierBL(id, dto); }

  @Post(':id/lignes') @Roles(...ROLES_BL) @ApiOperation({ summary: 'Ajouter une ligne BL avec traçabilité lot — US-073' })
  addLigne(@Param('id') id: string, @Body() dto: CreateLigneBlDto, @CurrentUser() user: JwtUser) {
    return this.service.addLigneBL(id, dto, user.id);
  }

  @Delete(':id/lignes/:ligneId') @Roles(...ROLES_BL) @ApiOperation({ summary: 'Retirer une ligne d\'un BL non expédié (stock remis)' })
  supprimerLigne(@Param('id') id: string, @Param('ligneId') ligneId: string, @CurrentUser() user: JwtUser) {
    return this.service.supprimerLigneBL(id, ligneId, user.id);
  }

  @Put(':id/expedier') @Roles(...ROLES_BL) @ApiOperation({ summary: 'Marquer le BL comme expédié' })
  expedier(@Param('id') id: string) { return this.service.expedier(id); }

  @Put(':id/livrer') @Roles(...ROLES_BL) @ApiOperation({ summary: 'Confirmer la livraison avec preuve (POD)' })
  livrer(@Param('id') id: string, @Body('podUrl') podUrl?: string) { return this.service.confirmerLivraison(id, podUrl); }
}

// ── Module ────────────────────────────────────────────────────────────────────
@Module({
  imports: [TypeOrmModule.forFeature([
    CommandeClient, LigneCommandeClient, BonLivraison, LigneBl, Lot, MouvementStock,
  ])],
  controllers: [CommandesClientsController, BonsLivraisonController],
  providers: [ExpeditionsService, VentesCommunService],
  exports: [ExpeditionsService, VentesCommunService],
})
export class ExpeditionsModule {}
