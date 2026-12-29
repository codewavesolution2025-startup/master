import {
  Controller, Get, Post, Put, Delete, Param, Body, UseGuards, Query, Module,
  Injectable, NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery, ApiProperty } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Type } from 'class-transformer';
import {
  IsNumber, IsOptional, IsString, IsDateString, Min, Max, IsInt, IsBoolean, MaxLength,
  IsArray, ArrayMaxSize, ValidateNested,
} from 'class-validator';
import { OrdreFabrication, DeclarationProduction, ConsommationMp } from '../../database/entities/production.entity';
import { OfComposant, OfSousProduit } from '../../database/entities/fabrication.entity';
import { Lot, MouvementStock } from '../../database/entities/stock.entity';
import { StatutOF, StatutLot, MouvementType, UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../../common/validators/is-uuid';
import { MrpCommunService, arrondi } from '../mrp/mrp-commun';
import { OrganisationService, problemesOperateur, aujourdhui } from '../../rh/organisation';
import { RhModule } from '../../rh/rh.module';

// ═══════════════════════════════════════════════════════════════════════════
// Ordres de fabrication (inspiré d'Odoo mrp.production)
//
//  Brouillon (PLANIFIE) → Confirmé (VALIDE / LANCE) → En cours → À clôturer (TERMINE) → Fait (CLOS)
//  - la nomenclature est choisie parmi celles de l'article (proposée : séquence la plus basse)
//  - à la confirmation : composants (kits éclatés), sous-produits et ordres de travail générés
//  - « Vérifier la disponibilité » réserve les composants disponibles
//  - « Produire » : consommations (lots FEFO), entrée du produit fini et des sous-produits,
//    coût réel (CUMP mis à jour), politique de consommation, reliquat éventuel
// ═══════════════════════════════════════════════════════════════════════════

const ROLES_PROD = [UserRole.ADMIN, UserRole.RESP_PROD, UserRole.DIRECTEUR];
const ROLES_ATELIER = [UserRole.ADMIN, UserRole.RESP_PROD, UserRole.OPERATEUR, UserRole.DIRECTEUR];
const CONFIRMES: StatutOF[] = [StatutOF.VALIDE, StatutOF.LANCE, StatutOF.EN_COURS, StatutOF.TERMINE];
const FINIS: StatutOF[] = [StatutOF.CLOS, StatutOF.ANNULE];

const verifierId = (id: string) => { if (!UUID_PG_REGEX.test(id)) throw new BadRequestException('Identifiant invalide'); };

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class CreateOFDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty({ required: false, description: 'Nomenclature choisie (sinon celle proposée pour l\'article)' }) @IsOptional() @IsUuid() nomenclatureVersionId?: string;
  @ApiProperty({ required: false, description: 'Sinon la gamme de la nomenclature' }) @IsOptional() @IsUuid() gammeId?: string;
  @ApiProperty() @IsUuid() siteId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantitePrevue: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateDebutPrevue?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateFinPrevue?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() commandeClientId?: string;
  @ApiProperty({ required: false, description: '1 = urgente … 5 = basse' }) @IsOptional() @IsInt() @Min(1) @Max(5) priorite?: number;
  @ApiProperty({ required: false, description: 'Confirmer immédiatement' }) @IsOptional() @IsBoolean() confirmer?: boolean;
}

export class ModifierOFDto {
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() nomenclatureVersionId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() gammeId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() siteId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0.001) quantitePrevue?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateDebutPrevue?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateFinPrevue?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() @Min(1) @Max(5) priorite?: number;
}

export class ComposantOFDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty() @IsNumber() @Min(0) qtePrevue: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() operationGammeId?: string | null;
}

export class ModifierComposantOFDto {
  @ApiProperty() @IsNumber() @Min(0) qtePrevue: number;
}

export class ConsommationSaisieDto {
  @ApiProperty() @IsUuid() composantId: string;
  @ApiProperty() @IsNumber() @Min(0) quantite: number;
  @ApiProperty({ required: false, description: 'Sinon lots choisis automatiquement (DLUO puis ancienneté)' }) @IsOptional() @IsUuid() lotId?: string;
}

export class SousProduitSaisieDto {
  @ApiProperty() @IsUuid() id: string;
  @ApiProperty() @IsNumber() @Min(0) quantite: number;
}

export class ProduireDto {
  @ApiProperty({ description: 'Quantité bonne produite' }) @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) quantiteRebut?: number;
  @ApiProperty({ required: false, description: 'Numéro du lot fabriqué (généré sinon)' }) @IsOptional() @IsString() @MaxLength(60) lotNumero?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateDluo?: string;
  @ApiProperty({ required: false, type: [ConsommationSaisieDto], description: 'Sinon consommation proportionnelle' })
  @IsOptional() @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => ConsommationSaisieDto)
  consommations?: ConsommationSaisieDto[];
  @ApiProperty({ required: false, type: [SousProduitSaisieDto] })
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => SousProduitSaisieDto)
  sousProduits?: SousProduitSaisieDto[];
  @ApiProperty({ required: false, description: 'Créer un OF pour la quantité restante' }) @IsOptional() @IsBoolean() reliquat?: boolean;
  @ApiProperty({ required: false, description: 'Accepter un écart de consommation (politique « avertissement »)' }) @IsOptional() @IsBoolean() confirmerEcart?: boolean;
}

export class RebutDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() lotId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(300) motif?: string;
}

// Compatibilité avec les anciens écrans
export class DeclarationProductionDto {
  @ApiProperty() @IsUuid() operationId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) quantiteProduite?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) quantiteRebut?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() codeMotifRebut?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) tempsPreparation?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) tempsProduction?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() commentaire?: string;
}
export class ConsommationMpDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() lotId?: string;
  @ApiProperty() @IsNumber() @Min(0) qteReelle: number;
}
export class CloturerOFDto {
  @ApiProperty() @IsNumber() @Min(0) quantiteProduiteFinale: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) quantiteRebutFinale?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() commentaire?: string;
}

export class AffectationOperationDto {
  @ApiProperty() @IsUuid() operationId: string;
  @ApiProperty({ required: false, nullable: true }) @IsOptional() @IsUuid() operateurId?: string | null;
}

export class PersonnelOfDto {
  @ApiProperty({ required: false, nullable: true, description: 'Responsable de l\'OF (employé)' }) @IsOptional() @IsUuid() responsableId?: string | null;
  @ApiProperty({ required: false, type: [AffectationOperationDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => AffectationOperationDto)
  operations?: AffectationOperationDto[];
  @ApiProperty({ required: false, description: 'Affecter malgré habilitation manquante ou absence' }) @IsOptional() @IsBoolean() forcer?: boolean;
}

export class OfSemiFinisDto {
  @ApiProperty({ required: false, default: true, description: 'Confirmer les OF créés' }) @IsOptional() @IsBoolean() confirmer?: boolean;
}

export class OrdreTeintesDto {
  @ApiProperty() @IsUuid() posteChargeId: string;
  @ApiProperty({ type: [String], description: 'OF dans l\'ordre de passage' }) @IsArray() @ArrayMaxSize(200) @IsUuid({ each: true }) ofIds: string[];
  @ApiProperty({ required: false, description: 'Début du premier OF (sinon le plus tôt prévu, ou maintenant)' }) @IsOptional() @IsDateString() debut?: string;
}

const UNITES_ENTIERES = ['u', 'U', 'pce', 'pcs', 'pc', 'unite', 'unité', 'piece', 'pièce'];

/** Facteur de purge d'un changement de couleur : vers plus foncé ×1, vers plus clair plus long */
export const facteurTeinte = (de: { id: string; clarte: number } | null, vers: { id: string; clarte: number }) => {
  if (!de || de.id === vers.id) return 0;
  return vers.clarte >= de.clarte ? 1 : 1 + (de.clarte - vers.clarte) * 0.5;
};

// ── Service ───────────────────────────────────────────────────────────────────
@Injectable()
export class OrdresFabricationService {
  constructor(
    @InjectRepository(OrdreFabrication) private readonly repo: Repository<OrdreFabrication>,
    private readonly dataSource: DataSource,
    private readonly mrp: MrpCommunService,
    private readonly organisation: OrganisationService,
  ) {}

  // ── Lecture ────────────────────────────────────────────────────────────────
  async findAll(filters: { statut?: string; articleId?: string; siteId?: string; page?: number; limit?: number; recherche?: string; enCours?: boolean; typeArticle?: string; couleurId?: string; employeId?: string }) {
    const page = Number(filters.page) || 1;
    const limit = Math.min(200, Number(filters.limit) || 50);
    const qb = this.repo.createQueryBuilder('of')
      .leftJoinAndSelect('of.article', 'article')
      .leftJoinAndSelect('article.couleur', 'couleur')
      .leftJoinAndSelect('of.site', 'site')
      .leftJoinAndSelect('of.gamme', 'gamme')
      .leftJoinAndSelect('of.nomenclatureVersion', 'nomenclature')
      .where('1=1');
    if (filters.statut) qb.andWhere('of.statut = :statut', { statut: filters.statut });
    if (filters.enCours) qb.andWhere(`of.statut NOT IN ('CLOS','ANNULE')`);
    if (filters.articleId) qb.andWhere('of.article_id = :articleId', { articleId: filters.articleId });
    if (filters.siteId) qb.andWhere('of.site_id = :siteId', { siteId: filters.siteId });
    if (filters.recherche) qb.andWhere('(of.reference ILIKE :r OR article.reference ILIKE :r OR article.designation ILIKE :r OR couleur.libelle ILIKE :r)', { r: `%${filters.recherche}%` });
    if (filters.typeArticle) qb.andWhere('article.type::text = :ta', { ta: filters.typeArticle });
    if (filters.couleurId && UUID_PG_REGEX.test(filters.couleurId)) qb.andWhere('article.couleur_id = :cid', { cid: filters.couleurId });
    if (filters.employeId && UUID_PG_REGEX.test(filters.employeId)) {
      qb.andWhere('(of.responsable_id = :emp OR EXISTS (SELECT 1 FROM of_operations x WHERE x.of_id = of.id AND x.operateur_id = :emp))', { emp: filters.employeId });
    }
    const [data, total] = await qb
      .orderBy('of.priorite', 'ASC').addOrderBy('of.dateDebutPrevue', 'ASC', 'NULLS LAST').addOrderBy('of.createdAt', 'DESC')
      .skip((page - 1) * limit).take(limit).getManyAndCount();

    // Disponibilité des composants (Odoo : « Disponibilité des composants »)
    const ids = data.filter((o) => CONFIRMES.includes(o.statut)).map((o) => o.id);
    const dispo = new Map<string, string>();
    for (const id of ids) dispo.set(id, this.statutDisponibilite(await this.mrp.disponibiliteComposants(id)));
    const personnel = await this.personnelResume(data.map((o) => o.id));
    return { data: data.map((o) => ({ ...o, disponibilite: dispo.get(o.id) ?? null, ...(personnel.get(o.id) ?? { responsable: null, operateurs: [] }) })), total, page, limit };
  }

  /** Responsable et opérateurs affectés (liste des OF) */
  private async personnelResume(ids: string[]) {
    const res = new Map<string, { responsable: string | null; operateurs: string[] }>();
    if (!ids.length) return res;
    const r: any[] = await this.dataSource.query(`
      SELECT o.id, r.prenom || ' ' || r.nom AS responsable,
             ARRAY(SELECT DISTINCT e.prenom || ' ' || e.nom FROM of_operations x JOIN employes e ON e.id = x.operateur_id WHERE x.of_id = o.id) AS operateurs
      FROM ordres_fabrication o LEFT JOIN employes r ON r.id = o.responsable_id WHERE o.id = ANY($1::uuid[])
    `, [ids]);
    for (const x of r) res.set(x.id, { responsable: x.responsable, operateurs: x.operateurs || [] });
    return res;
  }

  private statutDisponibilite(lignes: { statut: string }[]) {
    const utiles = lignes.filter((l) => l.statut !== 'CONSOMME');
    if (!utiles.length) return 'PRET';
    if (utiles.every((l) => ['RESERVE', 'DISPONIBLE'].includes(l.statut))) return utiles.every((l) => l.statut === 'RESERVE') ? 'RESERVE' : 'PRET';
    if (utiles.some((l) => l.statut !== 'INDISPONIBLE')) return 'PARTIEL';
    return 'EN_ATTENTE';
  }

  async findOne(id: string, em: EntityManager = this.dataSource.manager) {
    verifierId(id);
    const of = await em.findOne(OrdreFabrication, {
      where: { id }, relations: ['article', 'article.couleur', 'site', 'gamme', 'gamme.operations', 'lotPf', 'nomenclatureVersion'],
    });
    if (!of) throw new NotFoundException('OF introuvable');
    if (of.gamme?.operations) of.gamme.operations.sort((a, b) => a.numeroOp - b.numeroOp);
    const [origine] = of.ofOrigineId ? await em.query('SELECT id, reference, statut FROM ordres_fabrication WHERE id = $1', [of.ofOrigineId]) : [];
    const reliquats = await em.query('SELECT id, reference, statut, quantite_prevue FROM ordres_fabrication WHERE of_origine_id = $1 ORDER BY created_at', [id]);
    const [{ nb }] = await em.query('SELECT count(*)::int AS nb FROM of_composants WHERE of_id = $1', [id]);
    const [parent] = of.ofParentId ? await em.query(`
      SELECT o.id, o.reference, o.statut, a.reference AS article FROM ordres_fabrication o JOIN articles a ON a.id = o.article_id WHERE o.id = $1`, [of.ofParentId]) : [];
    const enfants = await em.query(`
      SELECT o.id, o.reference, o.statut, o.quantite_prevue, o.quantite_produite, a.reference AS article, a.designation
      FROM ordres_fabrication o JOIN articles a ON a.id = o.article_id WHERE o.of_parent_id = $1 ORDER BY o.created_at`, [id]);
    const [responsable] = of.responsableId ? await em.query(`SELECT id, matricule, nom, prenom FROM employes WHERE id = $1`, [of.responsableId]) : [];
    return { ...of, origine: origine ?? null, reliquats, nbComposants: nb, parent: parent ?? null, enfants, responsable: responsable ?? null };
  }

  /** Composants avec quantités à consommer / réservées / consommées et disponibilité du site */
  async composants(id: string) {
    const of = await this.charger(this.dataSource.manager, id);
    const lignes = await this.dataSource.getRepository(OfComposant).find({
      where: { ofId: id }, relations: ['article', 'operationGamme'], order: { sequence: 'ASC', createdAt: 'ASC' },
    });
    const dispo = new Map((await this.mrp.disponibiliteComposants(id)).map((d) => [d.id, d]));
    const lots: any[] = await this.dataSource.query(`
      SELECT c.of_composant_id, lo.numero, SUM(c.qte_reelle) AS q FROM consommations_mp c
      LEFT JOIN lots lo ON lo.id = c.lot_id WHERE c.of_id = $1 AND c.of_composant_id IS NOT NULL
      GROUP BY c.of_composant_id, lo.numero
    `, [id]);
    const sousProduits = await this.dataSource.getRepository(OfSousProduit).find({ where: { ofId: id }, relations: ['article'] });
    const fab: any[] = lignes.length ? await this.dataSource.query(`
      SELECT a.id, a.fabrique, fn_nomenclature_par_defaut(a.id) IS NOT NULL AS a_nomenclature
      FROM articles a WHERE a.id = ANY($1::uuid[])`, [lignes.map((l) => l.articleId)]) : [];
    const fabParArticle = new Map(fab.map((x) => [x.id, x]));
    const enfants: any[] = await this.dataSource.query(`
      SELECT id, reference, statut, article_id, quantite_prevue FROM ordres_fabrication WHERE of_parent_id = $1 AND statut <> 'ANNULE'`, [id]);
    const res = lignes.map((l) => ({
      ...l,
      fabrique: !!(fabParArticle.get(l.articleId)?.fabrique && fabParArticle.get(l.articleId)?.a_nomenclature),
      ofEnfants: enfants.filter((e) => e.article_id === l.articleId).map((e) => ({ id: e.id, reference: e.reference, statut: e.statut, quantite: Number(e.quantite_prevue) })),
      ...(dispo.get(l.id) ? { besoin: dispo.get(l.id)!.besoin, disponible: dispo.get(l.id)!.disponible, statutDispo: dispo.get(l.id)!.statut } : {}),
      lotsConsommes: lots.filter((x) => x.of_composant_id === l.id).map((x) => ({ lot: x.numero, quantite: Number(x.q) })),
    }));
    const dispoGlobale = CONFIRMES.includes(of.statut) ? this.statutDisponibilite(res.map((r: any) => ({ statut: r.statutDispo ?? 'CONSOMME' }))) : null;
    return { composants: res, sousProduits, disponibilite: dispoGlobale };
  }

  /** Coûts théoriques (prévus) et réels : matières et main-d'œuvre */
  async couts(id: string) {
    const of = await this.charger(this.dataSource.manager, id);
    const [r] = await this.dataSource.query(`
      SELECT
        COALESCE((SELECT SUM(c.qte_prevue * CASE WHEN a.cump > 0 THEN a.cump ELSE a.prix_achat_std END)
                  FROM of_composants c JOIN articles a ON a.id = c.article_id WHERE c.of_id = $1), 0) AS mp_theorique,
        COALESCE((SELECT SUM(m.quantite * m.prix_unitaire) FROM mouvements_stock m
                  WHERE m.origine_type = 'OF' AND m.origine_id = $1 AND m.type_mouvement = 'SORTIE_CONSOMMATION'), 0) AS mp_reel,
        COALESCE((SELECT SUM(o.temps_prevu_min / 60.0 * p.cout_horaire) FROM of_operations o
                  JOIN postes_charge p ON p.id = o.poste_charge_id WHERE o.of_id = $1), 0) AS mo_theorique,
        COALESCE((SELECT SUM(o.temps_reel_min / 60.0 * p.cout_horaire) FROM of_operations o
                  JOIN postes_charge p ON p.id = o.poste_charge_id WHERE o.of_id = $1), 0) AS mo_reel
    `, [id]);
    const q = Number(of.quantiteProduite) > 0 ? Number(of.quantiteProduite) : Number(of.quantitePrevue);
    // OF fait : coûts figés à la production (main-d'œuvre prévue au prorata si temps réels non saisis)
    if (of.statut === StatutOF.CLOS) { r.mp_reel = of.coutMpReel; r.mo_reel = of.coutMoReel; }
    const theo = Number(r.mp_theorique) + Number(r.mo_theorique);
    const reel = Number(r.mp_reel) + Number(r.mo_reel);
    return {
      matieres: { theorique: arrondi(Number(r.mp_theorique), 2), reel: arrondi(Number(r.mp_reel), 2) },
      mainOeuvre: { theorique: arrondi(Number(r.mo_theorique), 2), reel: arrondi(Number(r.mo_reel), 2) },
      total: { theorique: arrondi(theo, 2), reel: arrondi(reel, 2) },
      unitaire: { theorique: arrondi(theo / Number(of.quantitePrevue), 4), reel: q > 0 && reel > 0 ? arrondi(reel / q, 4) : null },
    };
  }

  // ── Création / modification ────────────────────────────────────────────────
  async create(dto: CreateOFDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.creerDans(em, dto, userId);
      return this.findOne(of.id, em);
    });
  }

  /** Crée un brouillon complet (composants, sous-produits et opérations) sans le confirmer. */
  async createPreparedDraft(dto: CreateOFDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.creerDans(em, { ...dto, confirmer: false }, userId);
      await this.preparerBrouillonDans(em, of.id);
      return this.findOne(of.id, em);
    });
  }

  private async creerDans(em: EntityManager, dto: CreateOFDto, userId: string, extra: Partial<OrdreFabrication> = {}) {
    {
      const [a] = await em.query(`
        SELECT id, reference, fabrique, type::text AS type,
               EXISTS (SELECT 1 FROM articles v WHERE v.modele_id = articles.id) AS a_variantes
        FROM articles WHERE id = $1`, [dto.articleId]);
      if (!a) throw new NotFoundException('Article introuvable');
      if (a.a_variantes) throw new BadRequestException(`${a.reference} est un modèle décliné en couleurs : choisissez la variante (couleur) à fabriquer`);
      if (!a.fabrique) throw new BadRequestException(`${a.reference} n'est pas un article fabriqué (fiche article : « Fabriqué »)`);
      const [s] = await em.query('SELECT id FROM sites WHERE id = $1', [dto.siteId]);
      if (!s) throw new NotFoundException('Site introuvable');
      const bom = await this.choisirNomenclature(em, dto.articleId, dto.nomenclatureVersionId);
      if (!bom) throw new BadRequestException(`${a.reference} n'a aucune nomenclature active : créez-en une (Production › Nomenclatures)`);
      if (bom.type === 'KIT') throw new BadRequestException('Nomenclature de type kit : elle ne se fabrique pas, ses composants sont utilisés directement');

      const of = await em.save(OrdreFabrication, em.create(OrdreFabrication, {
        reference: await this.mrp.prochainNumero(em, 'OF'),
        articleId: dto.articleId, siteId: dto.siteId, quantitePrevue: dto.quantitePrevue,
        nomenclatureVersionId: bom.id, gammeId: dto.gammeId ?? bom.gamme_id ?? undefined,
        consommation: bom.consommation, priorite: dto.priorite ?? 3,
        commandeClientId: dto.commandeClientId,
        statut: StatutOF.PLANIFIE, createdBy: userId,
        dateDebutPrevue: dto.dateDebutPrevue ? new Date(dto.dateDebutPrevue) : undefined,
        dateFinPrevue: dto.dateFinPrevue ? new Date(dto.dateFinPrevue)
          : dto.dateDebutPrevue && bom.delai_jours ? new Date(new Date(dto.dateDebutPrevue).getTime() + bom.delai_jours * 86_400_000) : undefined,
        ...extra,
      } as any));
      if (dto.confirmer) await this.confirmerDans(em, of.id, userId);
      return of;
    }
  }

  async modifier(id: string, dto: ModifierOFDto) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF terminé ou annulé');
      const brouillon = of.statut === StatutOF.PLANIFIE;
      if (!brouillon && (dto.nomenclatureVersionId || dto.siteId || dto.gammeId !== undefined)) {
        throw new BadRequestException('Nomenclature, gamme et site ne se changent qu\'en brouillon');
      }
      const maj: any = {};
      if (dto.nomenclatureVersionId) {
        const bom = await this.choisirNomenclature(em, of.articleId, dto.nomenclatureVersionId);
        if (!bom) throw new BadRequestException('Nomenclature inactive ou d\'un autre article');
        maj.nomenclatureVersionId = bom.id; maj.consommation = bom.consommation;
        if (dto.gammeId === undefined) maj.gammeId = bom.gamme_id;
      }
      if (dto.gammeId !== undefined) maj.gammeId = dto.gammeId;
      if (dto.siteId) maj.siteId = dto.siteId;
      if (dto.priorite) maj.priorite = dto.priorite;
      if (dto.dateDebutPrevue !== undefined) maj.dateDebutPrevue = dto.dateDebutPrevue ? new Date(dto.dateDebutPrevue) : null;
      if (dto.dateFinPrevue !== undefined) maj.dateFinPrevue = dto.dateFinPrevue ? new Date(dto.dateFinPrevue) : null;
      if (dto.quantitePrevue && Number(dto.quantitePrevue) !== Number(of.quantitePrevue)) {
        if (!brouillon) {
          // Odoo : changement de quantité produite → quantités des composants recalculées au prorata
          const ratio = dto.quantitePrevue / Number(of.quantitePrevue);
          await em.query(`UPDATE of_composants SET qte_prevue = ROUND(qte_prevue * $2, 4), qte_reservee = LEAST(qte_reservee, ROUND(qte_prevue * $2, 4)) WHERE of_id = $1`, [id, ratio]);
          await em.query(`UPDATE of_sous_produits SET qte_prevue = ROUND(qte_prevue * $2, 4) WHERE of_id = $1`, [id, ratio]);
          await em.query(`
            UPDATE of_operations o SET temps_prevu_min = og.temps_preparation + og.temps_unitaire * $2 + og.temps_nettoyage
            FROM operations_gamme og WHERE og.id = o.operation_gamme_id AND o.of_id = $1 AND o.statut = 'A_FAIRE'
          `, [id, dto.quantitePrevue]);
          if (of.statut === StatutOF.LANCE || Number(of.quantiteLancee) > 0) maj.quantiteLancee = dto.quantitePrevue;
        }
        maj.quantitePrevue = dto.quantitePrevue;
      }
      if (Object.keys(maj).length) await em.update(OrdreFabrication, id, maj);
      return this.findOne(id, em);
    });
  }

  // ── Workflow ───────────────────────────────────────────────────────────────
  /** Brouillon → confirmé : composants (kits éclatés), sous-produits et ordres de travail */
  async confirmer(id: string, userId: string) {
    return this.dataSource.transaction(async (em) => {
      await this.confirmerDans(em, id, userId);
      return this.findOne(id, em);
    });
  }

  /** Calcule la structure issue de la nomenclature en conservant le statut Brouillon. */
  async preparerBrouillon(id: string) {
    return this.dataSource.transaction(async (em) => {
      await this.preparerBrouillonDans(em, id);
      return this.findOne(id, em);
    });
  }

  private async preparerBrouillonDans(em: EntityManager, id: string) {
    const of = await this.charger(em, id, true);
    if (of.statut !== StatutOF.PLANIFIE) throw new BadRequestException('Seul un OF brouillon peut être préparé');
    const bom = of.nomenclatureVersionId
      ? (await em.query('SELECT id, statut, type FROM versions_nomenclature WHERE id = $1', [of.nomenclatureVersionId]))[0]
      : await this.mrp.nomenclatureParDefaut(of.articleId, em);
    if (!bom) throw new BadRequestException('Aucune nomenclature active pour cet article');
    if (bom.type === 'KIT') throw new BadRequestException('Une nomenclature de type kit ne peut pas être fabriquée');

    await em.delete(OfComposant, { ofId: id, ajouteManuellement: false });
    for (const b of await this.mrp.eclater(bom.id, Number(of.quantitePrevue), em, 0, of.articleId)) {
      await em.insert(OfComposant, {
        ofId: id, articleId: b.articleId, ligneNomenclatureId: b.ligneNomenclatureId,
        operationGammeId: b.operationGammeId, sequence: b.sequence, qtePrevue: b.quantite,
      });
    }
    await em.delete(OfSousProduit, { ofId: id });
    await em.query(`
      INSERT INTO of_sous_produits (of_id, article_id, qte_prevue, part_cout_pct)
      SELECT $1, sp.article_id, ROUND(sp.quantite * $2 / v.quantite_base, 4), sp.part_cout_pct
      FROM nomenclature_sous_produits sp JOIN versions_nomenclature v ON v.id = sp.version_id
      WHERE sp.version_id = $3
    `, [id, of.quantitePrevue, bom.id]);

    await this.genererOperations(em, of);
    await em.update(OrdreFabrication, id, { nomenclatureVersionId: bom.id });
    return bom;
  }

  private async confirmerDans(em: EntityManager, id: string, userId: string) {
    const of = await this.charger(em, id, true);
    if (of.statut !== StatutOF.PLANIFIE) throw new BadRequestException('Seul un OF brouillon peut être confirmé');
    const bom = await this.preparerBrouillonDans(em, id);
    await em.update(OrdreFabrication, id, {
      statut: StatutOF.VALIDE, nomenclatureVersionId: bom.id, validePar: userId, quantiteLancee: of.quantitePrevue,
    });
  }

  /** Ordres de travail depuis la gamme ; durée « calculée » = moyenne des derniers OF réalisés */
  private async genererOperations(em: EntityManager, of: OrdreFabrication) {
    if (!of.gammeId) return;
    const [{ n }] = await em.query('SELECT count(*)::int AS n FROM of_operations WHERE of_id = $1', [of.id]);
    if (n) return;
    await em.query(`
      INSERT INTO of_operations (of_id, operation_gamme_id, numero_op, libelle, poste_charge_id, machine_id, temps_prevu_min)
      SELECT $1, og.id, og.numero_op, og.libelle, og.poste_charge_id, og.machine_id,
             og.temps_preparation + og.temps_nettoyage + $2 * CASE
               WHEN og.mode_duree = 'CALCULE' THEN COALESCE((
                 SELECT AVG(h.temps_reel_min / NULLIF(h.qte_bonne + h.qte_rebut, 0))
                 FROM (SELECT temps_reel_min, qte_bonne, qte_rebut FROM of_operations x
                       WHERE x.operation_gamme_id = og.id AND x.statut = 'TERMINEE' AND x.temps_reel_min > 0
                       ORDER BY x.date_fin_reelle DESC NULLS LAST LIMIT og.nb_of_calcul) h), og.temps_unitaire)
               ELSE og.temps_unitaire END
      FROM operations_gamme og WHERE og.gamme_id = $3 ORDER BY og.numero_op
    `, [of.id, of.quantitePrevue, of.gammeId]);
  }

  /** « Vérifier la disponibilité » : réserve ce qui peut l'être sur le site de l'OF */
  async reserver(id: string) {
    await this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (!CONFIRMES.includes(of.statut)) throw new BadRequestException('Confirmez l\'OF avant de réserver');
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`reservation:${of.siteId}`]);
      for (const d of await this.mrp.disponibiliteComposants(id, em)) {
        const q = arrondi(Math.min(d.besoin, d.disponible));
        await em.update(OfComposant, d.id, { qteReservee: q });
      }
    });
    return this.composants(id);
  }

  async liberer(id: string) {
    await this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      await em.update(OfComposant, { ofId: id }, { qteReservee: 0 });
    });
    return this.composants(id);
  }

  async ajouterComposant(id: string, dto: ComposantOFDto) {
    await this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF terminé ou annulé');
      if (dto.articleId === of.articleId) throw new BadRequestException('Le produit fabriqué ne peut pas être son propre composant');
      const [{ s }] = await em.query('SELECT COALESCE(MAX(sequence), 0) + 10 AS s FROM of_composants WHERE of_id = $1', [id]);
      await em.insert(OfComposant, { ofId: id, articleId: dto.articleId, qtePrevue: dto.qtePrevue, operationGammeId: dto.operationGammeId ?? null, sequence: Number(s), ajouteManuellement: true });
    });
    return this.composants(id);
  }

  async modifierComposant(id: string, composantId: string, dto: ModifierComposantOFDto) {
    await this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF terminé ou annulé');
      const c = await em.findOne(OfComposant, { where: { id: composantId, ofId: id } });
      if (!c) throw new NotFoundException('Composant introuvable');
      await em.update(OfComposant, composantId, { qtePrevue: dto.qtePrevue, qteReservee: Math.min(Number(c.qteReservee), dto.qtePrevue) });
    });
    return this.composants(id);
  }

  async supprimerComposant(id: string, composantId: string) {
    await this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF terminé ou annulé');
      const c = await em.findOne(OfComposant, { where: { id: composantId, ofId: id } });
      if (!c) throw new NotFoundException('Composant introuvable');
      if (Number(c.qteConsommee) > 0) throw new BadRequestException('Composant déjà consommé en partie');
      await em.delete(OfComposant, composantId);
    });
    return this.composants(id);
  }

  /**
   * Produire (Odoo « Marquer comme fait ») : consomme les composants, entre le produit fini
   * (lot) et les sous-produits au coût réel, clôt l'OF et crée un reliquat si demandé.
   */
  async produire(id: string, dto: ProduireDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (of.statut === StatutOF.PLANIFIE) await this.confirmerDans(em, id, userId);
      else if (of.statut === StatutOF.SUSPENDU) throw new BadRequestException('OF bloqué : reprenez-le avant de produire');
      else if (!CONFIRMES.includes(of.statut)) throw new BadRequestException(`OF ${of.statut} : production impossible`);

      const prevue = Number(of.quantitePrevue);
      const ratio = Math.min(1, dto.quantite / prevue);
      const composants = await em.find(OfComposant, { where: { ofId: id }, relations: ['article'], order: { sequence: 'ASC' } });

      // 1. Quantités à consommer maintenant : saisies, sinon prorata de la quantité produite
      const saisies = new Map<string, ConsommationSaisieDto[]>();
      for (const s of dto.consommations ?? []) {
        if (!composants.some((c) => c.id === s.composantId)) throw new BadRequestException('Composant saisi absent de l\'OF');
        saisies.set(s.composantId, [...(saisies.get(s.composantId) ?? []), s]);
      }
      const plan = composants.map((c) => {
        const attendu = arrondi(Number(c.qtePrevue) * ratio);
        const deja = Number(c.qteConsommee);
        const lignes = saisies.get(c.id) ?? [{ composantId: c.id, quantite: Math.max(0, arrondi(attendu - deja)) }];
        const total = arrondi(deja + lignes.reduce((s, l) => s + l.quantite, 0));
        return { c, attendu, lignes, total };
      });

      // 2. Politique de consommation
      const ecarts = plan.filter((p) => Math.abs(p.total - p.attendu) > 1e-4)
        .map((p) => ({ article: p.c.article.reference, designation: p.c.article.designation, prevu: p.attendu, reel: p.total }));
      if (ecarts.length && of.consommation === 'STRICT') {
        throw new BadRequestException({ message: 'Consommation stricte : les quantités doivent correspondre à la nomenclature', ecarts });
      }
      if (ecarts.length && of.consommation === 'AVERTISSEMENT' && !dto.confirmerEcart) {
        throw new ConflictException({ message: 'Les consommations diffèrent de la nomenclature : confirmez pour continuer', ecarts });
      }

      // 3. Consommations (lots : saisis, sinon DLUO la plus proche puis plus ancien) + contrôle du stock
      let coutMatieres = 0;
      for (const p of plan) {
        for (const l of p.lignes.filter((x) => x.quantite > 0)) {
          const affectations = await this.affecterLots(em, p.c, of.siteId, l.quantite, l.lotId);
          const cump = await this.mrp.coutUnitaire(p.c.articleId, em);
          for (const a of affectations) {
            const mvt = await em.save(MouvementStock, em.create(MouvementStock, {
              articleId: p.c.articleId, lotId: a.lotId ?? undefined, siteId: of.siteId,
              typeMouvement: MouvementType.SORTIE_CONSOMMATION, quantite: a.quantite, sens: -1,
              prixUnitaire: cump, origineType: 'OF', origineId: id, createdBy: userId,
              commentaire: of.reference,
            } as any));
            await em.insert(ConsommationMp, {
              ofId: id, articleId: p.c.articleId, lotId: a.lotId ?? undefined, ofComposantId: p.c.id,
              qteTheorique: arrondi(p.attendu * a.quantite / Math.max(l.quantite, 1e-9), 3), qteReelle: a.quantite,
              mouvementId: (mvt as any).id,
            } as any);
            coutMatieres += a.quantite * cump;
          }
        }
        await em.update(OfComposant, p.c.id, { qteConsommee: p.total, qteReservee: 0 });
      }
      // Anciennes réservations (lancement historique) : annulées
      await em.query(`
        INSERT INTO mouvements_stock (article_id, lot_id, site_id, type_mouvement, quantite, sens, origine_type, origine_id, created_by, commentaire)
        SELECT article_id, lot_id, site_id, 'RESERVATION', -SUM(quantite * sens), 1, 'OF', origine_id, $2, 'Libération réservation'
        FROM mouvements_stock WHERE origine_type = 'OF' AND origine_id = $1 AND type_mouvement = 'RESERVATION'
        GROUP BY article_id, lot_id, site_id, origine_id HAVING SUM(quantite * sens) < 0
      `, [id, userId]);

      // 4. Coût réel : matières + main-d'œuvre (temps réels des ordres de travail, sinon prévus)
      const [{ mo }] = await em.query(`
        SELECT COALESCE(SUM(CASE WHEN o.temps_reel_min > 0 THEN o.temps_reel_min ELSE o.temps_prevu_min * $2 END / 60.0 * p.cout_horaire), 0) AS mo
        FROM of_operations o JOIN postes_charge p ON p.id = o.poste_charge_id WHERE o.of_id = $1
      `, [id, ratio]);
      const sousProduits = await em.find(OfSousProduit, { where: { ofId: id } });
      const partSp = sousProduits.reduce((s, x) => s + Number(x.partCoutPct), 0) / 100;
      const coutTotal = coutMatieres + Number(mo);
      const coutUnitairePf = arrondi(coutTotal * (1 - partSp) / dto.quantite, 4);

      // 5. Entrée du produit fini (lot) au coût réel, CUMP mis à jour
      const [article] = await em.query('SELECT reference, duree_vie_jours FROM articles WHERE id = $1', [of.articleId]);
      const numero = dto.lotNumero?.trim() || `LOT-${of.reference}`;
      if (await em.findOne(Lot, { where: { numero, articleId: of.articleId } })) throw new BadRequestException(`Le lot ${numero} existe déjà pour ${article.reference}`);
      const lot = await em.save(Lot, em.create(Lot, {
        numero, articleId: of.articleId, siteId: of.siteId, quantiteInitiale: dto.quantite,
        statut: StatutLot.DISPONIBLE, dateReception: new Date(), dateFabrication: new Date(),
        dateDluo: dto.dateDluo ? new Date(dto.dateDluo)
          : article.duree_vie_jours ? new Date(Date.now() + Number(article.duree_vie_jours) * 86_400_000) : undefined,
      } as any));
      const emplacementPf = await this.emplacementEntree(em, of.articleId, of.siteId);
      if (emplacementPf) await em.update(Lot, (lot as any).id, { emplacementId: emplacementPf } as any);
      await this.entrerStock(em, of.articleId, of.siteId, (lot as any).id, dto.quantite, coutUnitairePf, id, userId, of.reference, emplacementPf);

      for (const sp of sousProduits) {
        const saisi = dto.sousProduits?.find((x) => x.id === sp.id);
        const q = saisi ? saisi.quantite : arrondi(Number(sp.qtePrevue) * ratio);
        if (q <= 0) continue;
        const cout = arrondi(coutTotal * Number(sp.partCoutPct) / 100 / q, 4);
        await this.entrerStock(em, sp.articleId, of.siteId, null, q, cout, id, userId, `${of.reference} (sous-produit)`, await this.emplacementEntree(em, sp.articleId, of.siteId));
        await em.update(OfSousProduit, sp.id, { qteProduite: q });
      }

      // 6. Clôture et reliquat
      await em.update(OrdreFabrication, id, {
        statut: StatutOF.CLOS, quantiteProduite: dto.quantite, quantiteRebut: dto.quantiteRebut ?? of.quantiteRebut ?? 0,
        lotPfId: (lot as any).id, dateFinReelle: new Date(), dateDebutReelle: of.dateDebutReelle ?? new Date(),
        coutMpReel: arrondi(coutMatieres, 2), coutMoReel: arrondi(Number(mo), 2),
      });
      await em.query(`UPDATE of_operations SET statut = 'TERMINEE', date_fin_reelle = COALESCE(date_fin_reelle, now()) WHERE of_id = $1 AND statut <> 'TERMINEE'`, [id]);

      let reliquat: any = null;
      const reste = arrondi(prevue - dto.quantite, 3);
      if (dto.reliquat && reste > 0) {
        const [{ n }] = await em.query('SELECT count(*)::int AS n FROM ordres_fabrication WHERE of_origine_id = $1', [id]);
        const r = await em.save(OrdreFabrication, em.create(OrdreFabrication, {
          reference: `${of.reference}-${String(n + 1).padStart(3, '0')}`.slice(0, 30),
          articleId: of.articleId, siteId: of.siteId, quantitePrevue: reste,
          nomenclatureVersionId: of.nomenclatureVersionId, gammeId: of.gammeId, consommation: of.consommation,
          priorite: of.priorite, commandeClientId: of.commandeClientId, ofOrigineId: id,
          dateDebutPrevue: of.dateDebutPrevue, dateFinPrevue: of.dateFinPrevue,
          statut: StatutOF.PLANIFIE, createdBy: userId,
        } as any));
        await this.confirmerDans(em, r.id, userId);
        reliquat = { id: r.id, reference: r.reference, quantite: reste };
      }
      return { of: await this.findOne(id, em), lot: { id: (lot as any).id, numero }, reliquat, coutUnitaire: coutUnitairePf };
    });
  }

  /** Mise au rebut d'un composant ou du produit (sortie de stock du site de l'OF) */
  async rebut(id: string, dto: RebutDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`stock:${dto.articleId}:${of.siteId}`]);
      const [{ dispo }] = await em.query(`
        SELECT COALESCE(SUM(quantite * sens) FILTER (WHERE type_mouvement <> 'RESERVATION'), 0) AS dispo
        FROM mouvements_stock WHERE article_id = $1 AND site_id = $2 AND ($3::uuid IS NULL OR lot_id = $3)
      `, [dto.articleId, of.siteId, dto.lotId ?? null]);
      if (Number(dispo) + 1e-9 < dto.quantite) throw new BadRequestException(`Stock insuffisant : ${Number(dispo)} disponible`);
      const cump = await this.mrp.coutUnitaire(dto.articleId, em);
      await em.insert(MouvementStock, {
        articleId: dto.articleId, lotId: dto.lotId, siteId: of.siteId, typeMouvement: MouvementType.SORTIE_REBUT,
        quantite: dto.quantite, sens: -1, prixUnitaire: cump, origineType: 'OF', origineId: id,
        commentaire: `Rebut ${of.reference}${dto.motif ? ` — ${dto.motif}` : ''}`, createdBy: userId,
      } as any);
      if (dto.articleId === of.articleId) {
        await em.update(OrdreFabrication, id, { quantiteRebut: () => `quantite_rebut + ${Number(dto.quantite)}` } as any);
      }
      return { ok: true };
    });
  }

  async annuler(id: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF déjà terminé ou annulé');
      const [{ n }] = await em.query(`SELECT count(*)::int AS n FROM consommations_mp WHERE of_id = $1`, [id]);
      if (n) throw new BadRequestException('Des composants ont déjà été consommés : terminez l\'OF (Produire) plutôt que de l\'annuler');
      await em.update(OfComposant, { ofId: id }, { qteReservee: 0 });
      await em.query(`
        INSERT INTO mouvements_stock (article_id, lot_id, site_id, type_mouvement, quantite, sens, origine_type, origine_id, created_by, commentaire)
        SELECT article_id, lot_id, site_id, 'RESERVATION', -SUM(quantite * sens), 1, 'OF', origine_id, $2, 'Annulation OF'
        FROM mouvements_stock WHERE origine_type = 'OF' AND origine_id = $1 AND type_mouvement = 'RESERVATION'
        GROUP BY article_id, lot_id, site_id, origine_id HAVING SUM(quantite * sens) < 0
      `, [id, of.createdBy]);
      await em.update(OrdreFabrication, id, { statut: StatutOF.ANNULE });
      return this.findOne(id, em);
    });
  }

  async suspendre(id: string, motif: string) {
    const of = await this.charger(this.dataSource.manager, id);
    if (!CONFIRMES.includes(of.statut)) throw new BadRequestException('OF non suspendable dans ce statut');
    await this.repo.update(id, { statut: StatutOF.SUSPENDU, motifSuspension: motif || 'Bloqué' });
    return this.findOne(id);
  }

  async reprendre(id: string) {
    const of = await this.charger(this.dataSource.manager, id);
    if (of.statut !== StatutOF.SUSPENDU) throw new BadRequestException('OF non bloqué');
    const [{ n }] = await this.dataSource.query(`SELECT count(*)::int AS n FROM of_operations WHERE of_id = $1 AND statut <> 'A_FAIRE'`, [id]);
    await this.repo.update(id, { statut: n ? StatutOF.EN_COURS : StatutOF.VALIDE, motifSuspension: null as any });
    return this.findOne(id);
  }

  // ── Compatibilité (anciens écrans / API) ──────────────────────────────────
  /** Ancien « lancer » : confirme si besoin, réserve et passe l'OF à LANCE */
  async lancer(id: string, userId: string) {
    const of = await this.charger(this.dataSource.manager, id);
    if (of.statut === StatutOF.PLANIFIE) await this.confirmer(id, userId);
    const r = await this.reserver(id);
    await this.repo.update({ id, statut: StatutOF.VALIDE }, { statut: StatutOF.LANCE, dateDebutReelle: new Date() });
    return { message: r.disponibilite === 'RESERVE' ? 'OF lancé, composants réservés' : 'OF lancé, réservation partielle', of: await this.findOne(id) };
  }

  async cloturer(id: string, dto: CloturerOFDto, userId: string) {
    return this.produire(id, { quantite: dto.quantiteProduiteFinale, quantiteRebut: dto.quantiteRebutFinale, confirmerEcart: true }, userId);
  }

  /** Consommation partielle en cours de fabrication */
  async enregistrerConsommation(id: string, dto: ConsommationMpDto, userId: string) {
    await this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (!CONFIRMES.includes(of.statut)) throw new BadRequestException('OF non confirmé ou terminé');
      let c = await em.findOne(OfComposant, { where: { ofId: id, articleId: dto.articleId }, relations: ['article'], order: { sequence: 'ASC' } });
      if (!c) {
        await em.insert(OfComposant, { ofId: id, articleId: dto.articleId, qtePrevue: 0, ajouteManuellement: true, sequence: 999 });
        c = await em.findOne(OfComposant, { where: { ofId: id, articleId: dto.articleId }, relations: ['article'] });
      }
      const cump = await this.mrp.coutUnitaire(dto.articleId, em);
      for (const a of await this.affecterLots(em, c!, of.siteId, dto.qteReelle, dto.lotId)) {
        const mvt = await em.save(MouvementStock, em.create(MouvementStock, {
          articleId: dto.articleId, lotId: a.lotId ?? undefined, siteId: of.siteId, typeMouvement: MouvementType.SORTIE_CONSOMMATION,
          quantite: a.quantite, sens: -1, prixUnitaire: cump, origineType: 'OF', origineId: id, createdBy: userId, commentaire: of.reference,
        } as any));
        await em.insert(ConsommationMp, {
          ofId: id, articleId: dto.articleId, lotId: a.lotId ?? undefined, ofComposantId: c!.id,
          qteTheorique: 0, qteReelle: a.quantite, mouvementId: (mvt as any).id,
        } as any);
      }
      await em.update(OfComposant, c!.id, {
        qteConsommee: arrondi(Number(c!.qteConsommee) + dto.qteReelle),
        qteReservee: Math.max(0, arrondi(Number(c!.qteReservee) - dto.qteReelle)),
      });
      if ([StatutOF.VALIDE, StatutOF.LANCE].includes(of.statut)) await em.update(OrdreFabrication, id, { statut: StatutOF.EN_COURS });
    });
    return this.composants(id);
  }

  async verifierDisponibiliteMp(id: string) {
    const of = await this.charger(this.dataSource.manager, id);
    let lignes: any[];
    if (of.statut === StatutOF.PLANIFIE) {
      const bom = of.nomenclatureVersionId ? { id: of.nomenclatureVersionId } : await this.mrp.nomenclatureParDefaut(of.articleId);
      const besoins = bom ? await this.mrp.eclater(bom.id, Number(of.quantitePrevue), undefined, 0, of.articleId) : [];
      lignes = [];
      for (const b of besoins) {
        const [s] = await this.dataSource.query(`
          SELECT a.reference, a.designation, a.unite_mesure,
                 COALESCE((SELECT SUM(m.quantite * m.sens) FROM mouvements_stock m WHERE m.article_id = a.id AND m.site_id = $2 AND m.type_mouvement <> 'RESERVATION'), 0) AS stock
          FROM articles a WHERE a.id = $1
        `, [b.articleId, of.siteId]);
        lignes.push({ article_id: b.articleId, reference: s.reference, designation: s.designation, unite_mesure: s.unite_mesure, qte_necessaire: b.quantite, stock_disponible: Number(s.stock) });
      }
    } else {
      const c = await this.composants(id);
      lignes = c.composants.map((x: any) => ({
        article_id: x.articleId, reference: x.article.reference, designation: x.article.designation, unite_mesure: x.article.uniteMesure,
        qte_necessaire: x.besoin ?? 0, stock_disponible: (x.disponible ?? 0) + Number(x.qteReservee),
      }));
    }
    const composants = lignes.map((l) => ({
      ...l, manquant: Math.max(0, arrondi(l.qte_necessaire - l.stock_disponible, 3)),
      statut: l.stock_disponible + 1e-9 >= l.qte_necessaire ? 'OK' : 'MANQUANT',
    }));
    return { ofId: id, reference: of.reference, quantitePrevue: of.quantitePrevue, estFaisable: composants.every((c) => c.statut === 'OK'), composants, nbManquants: composants.filter((c) => c.statut === 'MANQUANT').length };
  }

  async declarer(id: string, dto: DeclarationProductionDto, userId: string) {
    const of = await this.charger(this.dataSource.manager, id);
    if (![StatutOF.VALIDE, StatutOF.LANCE, StatutOF.EN_COURS].includes(of.statut)) throw new BadRequestException('OF non en production');
    await this.dataSource.query(`
      INSERT INTO declarations_production (of_id, operation_id, operateur_id, quantite_produite, quantite_rebut, code_motif_rebut, temps_preparation, temps_production, commentaire)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [id, dto.operationId, userId, dto.quantiteProduite || 0, dto.quantiteRebut || 0, dto.codeMotifRebut ?? null, dto.tempsPreparation || 0, dto.tempsProduction || 0, dto.commentaire ?? null]);
    await this.dataSource.query(`
      UPDATE ordres_fabrication SET statut = 'EN_COURS', quantite_produite = quantite_produite + $2, quantite_rebut = quantite_rebut + $3, updated_at = now() WHERE id = $1
    `, [id, dto.quantiteProduite || 0, dto.quantiteRebut || 0]);
    return { ok: true };
  }

  async getDeclarations(ofId: string) {
    verifierId(ofId);
    return this.dataSource.getRepository(DeclarationProduction).find({ where: { ofId }, relations: ['operation', 'operation.posteCharge'], order: { dateDeclaration: 'ASC' } });
  }

  async getConsommations(ofId: string) {
    verifierId(ofId);
    return this.dataSource.getRepository(ConsommationMp).find({ where: { ofId }, relations: ['article', 'lot'], order: { createdAt: 'ASC' } });
  }

  async getRapportEcarts(id: string) {
    verifierId(id);
    return this.dataSource.query(`
      SELECT c.article_id, a.reference, a.designation, a.unite_mesure,
             c.qte_prevue AS qte_theorique, c.qte_consommee AS qte_reelle, c.qte_consommee - c.qte_prevue AS ecart_qte,
             ROUND(((c.qte_consommee - c.qte_prevue) / NULLIF(c.qte_prevue, 0) * 100)::numeric, 2) AS ecart_pct,
             ROUND(((c.qte_consommee - c.qte_prevue) * CASE WHEN a.cump > 0 THEN a.cump ELSE a.prix_achat_std END)::numeric, 2) AS ecart_valeur_eur
      FROM of_composants c JOIN articles a ON a.id = c.article_id
      WHERE c.of_id = $1 AND ABS(c.qte_consommee - c.qte_prevue) > 0.001
      ORDER BY ABS(c.qte_consommee - c.qte_prevue) DESC
    `, [id]);
  }

  // ── Semi-finis : OF enfants ────────────────────────────────────────────────
  /**
   * Crée les OF des semi-finis (composants fabriqués) qui manquent pour cet OF :
   * besoin restant − stock disponible − OF enfants déjà en cours. Chaque OF créé est lié à cet OF
   * (of_parent_id) et doit finir avant son début.
   */
  async creerOfSemiFinis(id: string, dto: OfSemiFinisDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF terminé ou annulé');
      let besoins: { articleId: string; besoin: number; disponible: number }[];
      const [{ n }] = await em.query('SELECT count(*)::int AS n FROM of_composants WHERE of_id = $1', [id]);
      if (n > 0) {
        besoins = (await this.mrp.disponibiliteComposants(id, em)).map((d) => ({ articleId: d.articleId, besoin: d.besoin, disponible: d.disponible }));
      } else {
        const bom = of.nomenclatureVersionId ? { id: of.nomenclatureVersionId } : await this.mrp.nomenclatureParDefaut(of.articleId, em);
        if (!bom) throw new BadRequestException('Aucune nomenclature pour cet OF');
        const ecl = await this.mrp.eclater(bom.id, Number(of.quantitePrevue), em, 0, of.articleId);
        besoins = [];
        for (const b of ecl) {
          const [{ q }] = await em.query(`SELECT COALESCE(SUM(quantite * sens), 0) AS q FROM mouvements_stock WHERE article_id = $1 AND site_id = $2 AND type_mouvement <> 'RESERVATION'`, [b.articleId, of.siteId]);
          besoins.push({ articleId: b.articleId, besoin: b.quantite, disponible: Math.max(0, Number(q)) });
        }
      }
      // Regrouper par article (un semi-fini peut figurer sur plusieurs lignes)
      const parArticle = new Map<string, { besoin: number; disponible: number }>();
      for (const b of besoins) {
        const x = parArticle.get(b.articleId) ?? { besoin: 0, disponible: b.disponible };
        x.besoin += b.besoin; parArticle.set(b.articleId, x);
      }
      const crees: any[] = []; const ignores: any[] = [];
      for (const [articleId, b] of parArticle) {
        const [a] = await em.query(`
          SELECT reference, unite_mesure, fabrique, type::text AS type, fn_nomenclature_par_defaut(id) AS bom FROM articles WHERE id = $1`, [articleId]);
        if (!a?.fabrique || !a.bom) continue;
        const [bomType] = await em.query('SELECT type, delai_jours FROM versions_nomenclature WHERE id = $1', [a.bom]);
        if (bomType?.type === 'KIT') continue;
        const [{ enCours }] = await em.query(`
          SELECT COALESCE(SUM(GREATEST(quantite_prevue - COALESCE(quantite_produite, 0), 0)), 0) AS "enCours"
          FROM ordres_fabrication WHERE of_parent_id = $1 AND article_id = $2 AND statut NOT IN ('CLOS','ANNULE')`, [id, articleId]);
        let manque = arrondi(b.besoin - b.disponible - Number(enCours), 3);
        if (manque <= 1e-6) { ignores.push({ article: a.reference, raison: Number(enCours) > 0 ? 'OF déjà lancé' : 'en stock' }); continue; }
        if (UNITES_ENTIERES.includes(a.unite_mesure)) manque = Math.ceil(manque);
        const debutParent = of.dateDebutPrevue ? new Date(of.dateDebutPrevue) : null;
        const delai = Number(bomType?.delai_jours || 0);
        const enfant = await this.creerDans(em, {
          articleId, siteId: of.siteId, quantitePrevue: manque, priorite: of.priorite,
          dateFinPrevue: debutParent ? debutParent.toISOString() : undefined,
          dateDebutPrevue: debutParent ? new Date(debutParent.getTime() - Math.max(1, delai) * 86_400_000).toISOString() : undefined,
          commandeClientId: of.commandeClientId ?? undefined, confirmer: dto.confirmer !== false,
        } as CreateOFDto, userId, { ofParentId: id } as any);
        crees.push({ id: enfant.id, reference: enfant.reference, article: a.reference, quantite: manque });
      }
      return { crees, ignores, of: await this.findOne(id, em) };
    });
  }

  // ── Personnel de l'OF ──────────────────────────────────────────────────────
  /** Responsable, opérateur de chaque ordre de travail, candidats habilités et proposition */
  async personnel(id: string) {
    const of = await this.charger(this.dataSource.manager, id);
    const date = of.dateDebutPrevue && new Date(of.dateDebutPrevue) > new Date()
      ? new Date(of.dateDebutPrevue).toISOString().slice(0, 10) : aujourdhui();
    const ops: any[] = await this.dataSource.query(`
      SELECT o.id, o.numero_op AS "numeroOp", o.libelle, o.statut, o.poste_charge_id AS "posteChargeId", o.machine_id AS "machineId",
             p.code AS "posteCode", m.code AS "machineCode", o.operateur_id AS "operateurId",
             e.prenom AS "operateurPrenom", e.nom AS "operateurNom", e.matricule AS "operateurMatricule"
      FROM of_operations o JOIN postes_charge p ON p.id = o.poste_charge_id
      LEFT JOIN machines m ON m.id = o.machine_id LEFT JOIN employes e ON e.id = o.operateur_id
      WHERE o.of_id = $1 ORDER BY o.numero_op`, [id]);
    const operations = [];
    for (const o of ops) {
      const candidats = await this.organisation.candidats(o.machineId ? { machineId: o.machineId, date } : { posteChargeId: o.posteChargeId, date });
      const codes = [o.machineCode, o.posteCode].filter(Boolean);
      const affecte = (c: any) => !!c.affecteA && codes.some((k) => String(c.affecteA).split(', ').includes(k));
      const proposition = candidats.find((c: any) => c.disponible && affecte(c) && c.niveau !== 'APPRENTI')
        ?? candidats.find((c: any) => c.disponible && affecte(c))
        ?? candidats.find((c: any) => c.disponible && c.niveau !== 'APPRENTI')
        ?? candidats.find((c: any) => c.disponible) ?? null;
      operations.push({
        ...o,
        operateur: o.operateurId ? { id: o.operateurId, prenom: o.operateurPrenom, nom: o.operateurNom, matricule: o.operateurMatricule } : null,
        candidats: candidats.map((c: any) => ({ ...c, affecteIci: affecte(c) })),
        proposition: proposition ? { id: proposition.id, nom: `${proposition.prenom} ${proposition.nom}`, niveau: proposition.niveau, affecteIci: affecte(proposition) } : null,
      });
    }
    const [responsable] = of.responsableId ? await this.dataSource.query(`SELECT id, matricule, nom, prenom FROM employes WHERE id = $1`, [of.responsableId]) : [];
    const responsables = await this.dataSource.query(`
      SELECT e.id, e.matricule, e.nom, e.prenom, e.poste AS fonction,
             EXISTS (SELECT 1 FROM affectations a WHERE a.employe_id = e.id AND a.role IN ('CHEF_EQUIPE','RESPONSABLE')
                       AND a.date_debut <= $1::date AND (a.date_fin IS NULL OR a.date_fin >= $1::date)) AS encadrant
      FROM employes e WHERE e.statut = 'ACTIF' ORDER BY encadrant DESC, e.nom, e.prenom`, [date]);
    return { ofId: id, date, responsable: responsable ?? null, responsables, operations };
  }

  async enregistrerPersonnel(id: string, dto: PersonnelOfDto) {
    await this.dataSource.transaction(async (em) => {
      const of = await this.charger(em, id, true);
      if (FINIS.includes(of.statut)) throw new BadRequestException('OF terminé ou annulé');
      const date = of.dateDebutPrevue && new Date(of.dateDebutPrevue) > new Date()
        ? new Date(of.dateDebutPrevue).toISOString().slice(0, 10) : aujourdhui();
      const problemes: string[] = [];
      const maj: { opId: string; operateurId: string | null }[] = [];
      for (const a of dto.operations ?? []) {
        const [op] = await em.query('SELECT id, numero_op, statut, poste_charge_id, machine_id, operateur_id FROM of_operations WHERE id = $1 AND of_id = $2', [a.operationId, id]);
        if (!op) throw new BadRequestException('Ordre de travail absent de cet OF');
        const nouveau = a.operateurId ?? null;
        if (nouveau === op.operateur_id) continue;
        if (op.statut === 'TERMINEE') throw new BadRequestException(`Opération ${op.numero_op} terminée : opérateur figé`);
        if (nouveau) {
          const r = await problemesOperateur(em, nouveau, op.machine_id ? { machineId: op.machine_id } : { posteChargeId: op.poste_charge_id }, date);
          problemes.push(...r.problemes.map((p) => `Op. ${op.numero_op} — ${r.nom} : ${p}`));
        }
        maj.push({ opId: op.id, operateurId: nouveau });
      }
      if (dto.responsableId) {
        const [e] = await em.query(`SELECT prenom || ' ' || nom AS nom, statut::text AS statut FROM employes WHERE id = $1`, [dto.responsableId]);
        if (!e) throw new NotFoundException('Responsable introuvable');
        if (e.statut !== 'ACTIF') throw new BadRequestException(`${e.nom} n'est pas actif`);
      }
      if (problemes.length && !dto.forcer) {
        throw new ConflictException({ message: problemes.join('\n'), avertissements: problemes, confirmable: true });
      }
      for (const m of maj) await em.query('UPDATE of_operations SET operateur_id = $2 WHERE id = $1', [m.opId, m.operateurId]);
      if (dto.responsableId !== undefined) await em.update(OrdreFabrication, id, { responsableId: dto.responsableId ?? null });
    });
    return this.personnel(id);
  }

  // ── Plasturgie : ordre de passage des couleurs par presse ──────────────────
  /**
   * OF colorés à faire, regroupés par poste de la 1re opération (presse) :
   * ordre actuel (dates prévues) et ordre proposé (clair → foncé), avec les purges estimées.
   */
  async sequenceTeintes(siteId?: string) {
    const site = siteId && UUID_PG_REGEX.test(siteId) ? siteId : null;
    const rows: any[] = await this.dataSource.query(`
      WITH premiere AS (
        SELECT o.id AS of_id,
               COALESCE(
                 (SELECT x.poste_charge_id FROM of_operations x WHERE x.of_id = o.id ORDER BY x.numero_op LIMIT 1),
                 (SELECT g.poste_charge_id FROM operations_gamme g WHERE g.gamme_id = o.gamme_id ORDER BY g.numero_op LIMIT 1)) AS poste_id,
               COALESCE(
                 (SELECT SUM(x.temps_prevu_min) FROM of_operations x WHERE x.of_id = o.id
                    AND x.poste_charge_id = (SELECT y.poste_charge_id FROM of_operations y WHERE y.of_id = o.id ORDER BY y.numero_op LIMIT 1)),
                 (SELECT g.temps_preparation + g.temps_unitaire * o.quantite_prevue + g.temps_nettoyage FROM operations_gamme g WHERE g.gamme_id = o.gamme_id ORDER BY g.numero_op LIMIT 1),
                 0) AS duree_min
        FROM ordres_fabrication o
        WHERE o.statut IN ('PLANIFIE','VALIDE','LANCE','EN_COURS') AND ($1::uuid IS NULL OR o.site_id = $1)
      )
      SELECT o.id, o.reference, o.statut::text AS statut, o.priorite, o.date_debut_prevue::text AS "dateDebutPrevue", o.date_fin_prevue::text AS "dateFinPrevue",
             o.quantite_prevue AS "quantitePrevue",
             a.reference AS article, a.designation, a.unite_mesure AS unite,
             c.id AS "couleurId", c.code AS "couleurCode", c.libelle AS "couleurLibelle", c.hex, c.clarte,
             p.id AS "posteId", p.code AS "posteCode", p.libelle AS "posteLibelle",
             p.temps_changement_teinte_min AS "tempsChangement", p.purge_kg AS "purgeKg", p.capacite_h_jour AS "capaciteHJour",
             pr.duree_min AS "dureeMin", o.ordre_passage AS "ordrePassage"
      FROM premiere pr
      JOIN ordres_fabrication o ON o.id = pr.of_id
      JOIN articles a ON a.id = o.article_id
      JOIN couleurs c ON c.id = a.couleur_id
      JOIN postes_charge p ON p.id = pr.poste_id
      ORDER BY p.code, o.date_debut_prevue NULLS LAST, o.ordre_passage NULLS LAST, o.priorite, o.created_at`, [site]);

    const postes = new Map<string, any>();
    for (const r of rows) {
      const p = postes.get(r.posteId) ?? {
        posteId: r.posteId, code: r.posteCode, libelle: r.posteLibelle,
        tempsChangement: Number(r.tempsChangement), purgeKg: Number(r.purgeKg), capaciteHJour: Number(r.capaciteHJour) || 8, ofs: [] as any[],
      };
      p.ofs.push({ ...r, clarte: Number(r.clarte), dureeMin: Number(r.dureeMin), quantitePrevue: Number(r.quantitePrevue) });
      postes.set(r.posteId, p);
    }
    const res = [];
    for (const p of postes.values()) {
      // Couleur de départ : OF en cours, sinon dernier OF coloré terminé sur ce poste
      const enCours = p.ofs.find((o: any) => o.statut === 'EN_COURS');
      let depart: any = enCours ? { id: enCours.couleurId, clarte: enCours.clarte, libelle: enCours.couleurLibelle, hex: enCours.hex } : null;
      if (!depart) {
        const [d] = await this.dataSource.query(`
          SELECT c.id, c.clarte, c.libelle, c.hex FROM ordres_fabrication o
          JOIN articles a ON a.id = o.article_id JOIN couleurs c ON c.id = a.couleur_id
          WHERE o.statut = 'CLOS' AND EXISTS (SELECT 1 FROM of_operations x WHERE x.of_id = o.id AND x.poste_charge_id = $1)
          ORDER BY o.date_fin_reelle DESC NULLS LAST LIMIT 1`, [p.posteId]);
        depart = d ? { ...d, clarte: Number(d.clarte) } : null;
      }
      const aPlacer = p.ofs.filter((o: any) => o.statut !== 'EN_COURS');
      const actuel = [...(enCours ? [enCours] : []), ...aPlacer];
      // Proposé : clair → foncé ; à clarté égale, même couleur groupée, puis priorité et date
      const propose = [...(enCours ? [enCours] : []), ...[...aPlacer].sort((a: any, b: any) =>
        a.clarte - b.clarte || String(a.couleurCode).localeCompare(String(b.couleurCode)) || a.priorite - b.priorite
        || String(a.dateDebutPrevue ?? '9').localeCompare(String(b.dateDebutPrevue ?? '9')))];
      const bilan = (liste: any[]) => {
        let prec = enCours ? null : depart;
        let changements = 0; let facteur = 0;
        const etapes = liste.map((o) => {
          const f = prec ? facteurTeinte(prec, { id: o.couleurId, clarte: o.clarte }) : 0;
          if (f > 0) { changements++; facteur += f; }
          const e = { ofId: o.id, facteur: f, minutes: arrondi(f * p.tempsChangement, 1), purgeKg: arrondi(f * p.purgeKg, 2),
            difficulte: f === 0 ? null : f === 1 ? 'FACILE' : f <= 2 ? 'MOYEN' : 'DIFFICILE' };
          prec = { id: o.couleurId, clarte: o.clarte };
          return e;
        });
        return { changements, minutes: arrondi(facteur * p.tempsChangement, 1), purgeKg: arrondi(facteur * p.purgeKg, 2), etapes };
      };
      const bA = bilan(actuel); const bP = bilan(propose);
      res.push({
        ...p, couleurDepart: depart, enCours: enCours?.id ?? null,
        actuel: { ordre: actuel.map((o: any) => o.id), ...bA },
        propose: { ordre: propose.map((o: any) => o.id), ...bP },
        gainMinutes: arrondi(bA.minutes - bP.minutes, 1), gainPurgeKg: arrondi(bA.purgeKg - bP.purgeKg, 2),
      });
    }
    return res;
  }

  /**
   * Applique un ordre de passage : rang sur la presse, et dates prévues enchaînées
   * (durée de l'opération + changement de couleur, capacité journalière du poste).
   */
  async appliquerOrdreTeintes(dto: OrdreTeintesDto) {
    const seq = (await this.sequenceTeintes()).find((p: any) => p.posteId === dto.posteChargeId);
    if (!seq) throw new NotFoundException('Aucun OF coloré à planifier sur ce poste');
    const parId = new Map<string, any>(seq.ofs.map((o: any) => [o.id, o]));
    const ids = dto.ofIds.filter((x) => x !== seq.enCours);
    if (ids.some((x) => !parId.has(x))) throw new BadRequestException('OF absent de la file de ce poste');
    const aPlacer = seq.ofs.filter((o: any) => o.statut !== 'EN_COURS').map((o: any) => o.id);
    if (ids.length !== aPlacer.length || new Set(ids).size !== ids.length) throw new BadRequestException('Indiquez tous les OF à planifier de ce poste, une fois chacun');

    const jour = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const premiers = seq.ofs.filter((o: any) => o.dateDebutPrevue && o.statut !== 'EN_COURS').map((o: any) => String(o.dateDebutPrevue).slice(0, 10)).sort();
    const depart = dto.debut ? dto.debut.slice(0, 10) : premiers[0] && premiers[0] > aujourdhui() ? premiers[0] : aujourdhui();
    const minutesJour = seq.capaciteHJour * 60;
    let cumul = 0;
    let prec: any = seq.enCours ? parId.get(seq.enCours) : seq.couleurDepart ? { couleurId: seq.couleurDepart.id, clarte: seq.couleurDepart.clarte } : null;
    const date = (minutes: number) => { const d = new Date(`${depart}T12:00:00`); d.setDate(d.getDate() + Math.floor(minutes / minutesJour)); return jour(d); };
    await this.dataSource.transaction(async (em) => {
      let rang = 0;
      for (const id of ids) {
        const o: any = parId.get(id);
        const f = prec ? facteurTeinte({ id: prec.couleurId, clarte: prec.clarte }, { id: o.couleurId, clarte: o.clarte }) : 0;
        cumul += f * seq.tempsChangement;
        const debut = date(cumul);
        cumul += Math.max(1, o.dureeMin);
        await em.query(`UPDATE ordres_fabrication SET ordre_passage = $2, date_debut_prevue = $3::date, date_fin_prevue = $4::date, updated_at = now() WHERE id = $1`,
          [id, ++rang, debut, date(Math.max(cumul - 1, 0))]);
        prec = o;
      }
    });
    return (await this.sequenceTeintes()).find((p: any) => p.posteId === dto.posteChargeId);
  }

  // ── Interne ────────────────────────────────────────────────────────────────
  private async charger(em: EntityManager, id: string, verrou = false) {
    verifierId(id);
    const of = await em.findOne(OrdreFabrication, { where: { id }, ...(verrou ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!of) throw new NotFoundException('OF introuvable');
    return of;
  }

  private async choisirNomenclature(em: EntityManager, articleId: string, id?: string) {
    if (!id) {
      const d = await this.mrp.nomenclatureParDefaut(articleId, em);
      if (!d) return null;
      const [b] = await em.query('SELECT id, type, gamme_id, consommation, delai_jours FROM versions_nomenclature WHERE id = $1', [d.id]);
      return b;
    }
    const [b] = await em.query(`
      SELECT id, type, gamme_id, consommation, delai_jours FROM versions_nomenclature
      WHERE id = $1 AND statut = 'VALIDEE'
        AND (article_id = $2 OR article_id = (SELECT modele_id FROM articles WHERE id = $2))
    `, [id, articleId]);
    return b ?? null;
  }

  /** Répartit une quantité à sortir sur les lots du site (lot imposé, sinon DLUO puis ancienneté) */
  private async affecterLots(em: EntityManager, c: OfComposant, siteId: string, quantite: number, lotId?: string) {
    await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`stock:${c.articleId}:${siteId}`]);
    const stocks: any[] = await em.query(`
      SELECT m.lot_id, SUM(m.quantite * m.sens) AS q
      FROM mouvements_stock m LEFT JOIN lots l ON l.id = m.lot_id
      WHERE m.article_id = $1 AND m.site_id = $2 AND m.type_mouvement <> 'RESERVATION'
        AND ($3::uuid IS NULL OR m.lot_id = $3)
      GROUP BY m.lot_id, l.date_dluo, l.date_reception
      HAVING SUM(m.quantite * m.sens) > 0
      ORDER BY l.date_dluo NULLS LAST, l.date_reception NULLS LAST
    `, [c.articleId, siteId, lotId ?? null]);
    const total = stocks.reduce((s, x) => s + Number(x.q), 0);
    const ref = c.article?.reference ?? 'composant';
    if (total + 1e-9 < quantite) {
      throw new BadRequestException(`Stock insuffisant pour ${ref}${lotId ? ' (lot choisi)' : ''} : ${arrondi(total, 3)} disponible, ${arrondi(quantite, 3)} à consommer`);
    }
    const res: { lotId: string | null; quantite: number }[] = [];
    let reste = quantite;
    for (const s of stocks) {
      if (reste <= 1e-9) break;
      const q = arrondi(Math.min(reste, Number(s.q)), 4);
      res.push({ lotId: s.lot_id, quantite: q });
      reste = arrondi(reste - q, 4);
    }
    return res;
  }

  /** Entrée en stock au coût de fabrication, CUMP de l'article recalculé (moyenne pondérée) */
  /**
   * Où entre ce qui est fabriqué : emplacement par défaut de l'article, sinon
   * produit fini → magasin PF du site ; semi-fini → magasin en-cours ou bord de ligne ;
   * autre (sous-produit, rebroyé…) → magasin MP. Aucun magasin de ce type : stock du site sans emplacement.
   */
  private async emplacementEntree(em: EntityManager, articleId: string, siteId: string): Promise<string | null> {
    const [a] = await em.query('SELECT type::text AS type, emplacement_defaut_id FROM articles WHERE id = $1', [articleId]);
    if (a?.emplacement_defaut_id) return a.emplacement_defaut_id;
    const types = a?.type === 'PF' ? ['PF', 'EXPEDITION'] : a?.type === 'SF' ? ['EN_COURS', 'BORD_DE_LIGNE'] : ['MP'];
    const [e] = await em.query(`
      SELECT e.id FROM emplacements e JOIN magasins m ON m.id = e.magasin_id
      WHERE m.site_id = $1 AND m.actif AND COALESCE(e.actif, true) AND m.type = ANY($2::text[])
      ORDER BY array_position($2::text[], m.type::text), m.parent_id NULLS FIRST, m.code, e.code LIMIT 1
    `, [siteId, types]);
    return e?.id ?? null;
  }

  private async entrerStock(em: EntityManager, articleId: string, siteId: string, lotId: string | null, q: number, cout: number, ofId: string, userId: string, commentaire: string, emplacementId: string | null = null) {
    const [s] = await em.query(`
      SELECT COALESCE(SUM(quantite * sens) FILTER (WHERE type_mouvement <> 'RESERVATION'), 0) AS stock, a.cump
      FROM articles a LEFT JOIN mouvements_stock m ON m.article_id = a.id WHERE a.id = $1 GROUP BY a.cump
    `, [articleId]);
    const stock = Math.max(0, Number(s?.stock ?? 0));
    const cump = Number(s?.cump ?? 0);
    const nouveau = stock + q > 0 ? arrondi((stock * cump + q * cout) / (stock + q), 4) : cout;
    await em.insert(MouvementStock, {
      articleId, lotId: lotId ?? undefined, siteId, emplacementId: emplacementId ?? undefined, typeMouvement: MouvementType.ENTREE_PRODUCTION,
      quantite: q, sens: 1, prixUnitaire: cout, origineType: 'OF', origineId: ofId, createdBy: userId, commentaire,
    } as any);
    await em.query('UPDATE articles SET cump = $2 WHERE id = $1', [articleId, nouveau]);
  }
}

// ── Controller ────────────────────────────────────────────────────────────────
@ApiTags('production')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('ordres-fabrication')
export class OrdresFabricationController {
  constructor(private readonly service: OrdresFabricationService) {}

  @Get()
  @ApiQuery({ name: 'statut', required: false }) @ApiQuery({ name: 'articleId', required: false }) @ApiQuery({ name: 'siteId', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number }) @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'recherche', required: false }) @ApiQuery({ name: 'enCours', required: false, type: Boolean })
  @ApiOperation({ summary: 'Ordres de fabrication, avec la disponibilité des composants' })
  @ApiQuery({ name: 'typeArticle', required: false, enum: ['PF', 'SF'] }) @ApiQuery({ name: 'couleurId', required: false }) @ApiQuery({ name: 'employeId', required: false })
  findAll(
    @Query('statut') statut?: string, @Query('articleId') articleId?: string, @Query('siteId') siteId?: string,
    @Query('page') page?: number, @Query('limit') limit?: number, @Query('recherche') recherche?: string, @Query('enCours') enCours?: string,
    @Query('typeArticle') typeArticle?: string, @Query('couleurId') couleurId?: string, @Query('employeId') employeId?: string,
  ) {
    return this.service.findAll({ statut, articleId, siteId, page, limit, recherche, enCours: enCours === 'true', typeArticle, couleurId, employeId });
  }

  @Get(':id') @ApiOperation({ summary: 'Détail d\'un OF' })
  findOne(@Param('id') id: string) { return this.service.findOne(id); }

  @Get(':id/personnel') @ApiOperation({ summary: 'Responsable et opérateurs de l\'OF, candidats habilités, proposition' })
  personnel(@Param('id') id: string) { return this.service.personnel(id); }

  @Put(':id/personnel') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Affecter le responsable et les opérateurs de l\'OF' })
  enregistrerPersonnel(@Param('id') id: string, @Body() dto: PersonnelOfDto) { return this.service.enregistrerPersonnel(id, dto); }

  @Post(':id/of-semi-finis') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Créer les OF des semi-finis manquants (OF enfants)' })
  ofSemiFinis(@Param('id') id: string, @Body() dto: OfSemiFinisDto, @CurrentUser() u: JwtUser) { return this.service.creerOfSemiFinis(id, dto, u.id); }

  @Get(':id/composants') @ApiOperation({ summary: 'Composants : à consommer, réservé, consommé, disponibilité' })
  composants(@Param('id') id: string) { return this.service.composants(id); }

  @Get(':id/couts') @ApiOperation({ summary: 'Coûts prévus et réels (matières, main-d\'œuvre)' })
  couts(@Param('id') id: string) { return this.service.couts(id); }

  @Get(':id/disponibilite-mp') verifierMp(@Param('id') id: string) { return this.service.verifierDisponibiliteMp(id); }
  @Get(':id/declarations') getDeclarations(@Param('id') id: string) { return this.service.getDeclarations(id); }
  @Get(':id/consommations') getConsommations(@Param('id') id: string) { return this.service.getConsommations(id); }
  @Get(':id/rapport-ecarts') getRapportEcarts(@Param('id') id: string) { return this.service.getRapportEcarts(id); }

  @Post() @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Créer un OF (nomenclature proposée si non choisie)' })
  create(@Body() dto: CreateOFDto, @CurrentUser() user: JwtUser) { return this.service.create(dto, user.id); }

  @Put(':id') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Modifier (quantité, dates, priorité ; nomenclature en brouillon)' })
  modifier(@Param('id') id: string, @Body() dto: ModifierOFDto) { return this.service.modifier(id, dto); }

  @Put(':id/preparer') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Préparer un brouillon avec ses composants, sous-produits et opérations sans le confirmer' })
  preparer(@Param('id') id: string) { return this.service.preparerBrouillon(id); }

  @Put(':id/confirmer') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Confirmer : composants, sous-produits et ordres de travail générés' })
  confirmer(@Param('id') id: string, @CurrentUser() user: JwtUser) { return this.service.confirmer(id, user.id); }

  @Put(':id/valider') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Alias de confirmer (compatibilité)' })
  valider(@Param('id') id: string, @CurrentUser() user: JwtUser) { return this.service.confirmer(id, user.id); }

  @Put(':id/reserver') @Roles(...ROLES_ATELIER) @ApiOperation({ summary: 'Vérifier la disponibilité et réserver les composants' })
  reserver(@Param('id') id: string) { return this.service.reserver(id); }

  @Put(':id/liberer') @Roles(...ROLES_ATELIER) @ApiOperation({ summary: 'Annuler la réservation' })
  liberer(@Param('id') id: string) { return this.service.liberer(id); }

  @Put(':id/lancer') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Compatibilité : confirmer + réserver' })
  lancer(@Param('id') id: string, @CurrentUser() user: JwtUser) { return this.service.lancer(id, user.id); }

  @Post(':id/composants') @Roles(...ROLES_PROD)
  ajouterComposant(@Param('id') id: string, @Body() dto: ComposantOFDto) { return this.service.ajouterComposant(id, dto); }
  @Put(':id/composants/:composantId') @Roles(...ROLES_PROD)
  modifierComposant(@Param('id') id: string, @Param('composantId') cid: string, @Body() dto: ModifierComposantOFDto) { return this.service.modifierComposant(id, cid, dto); }
  @Delete(':id/composants/:composantId') @Roles(...ROLES_PROD)
  supprimerComposant(@Param('id') id: string, @Param('composantId') cid: string) { return this.service.supprimerComposant(id, cid); }

  @Post(':id/produire') @Roles(...ROLES_ATELIER) @ApiOperation({ summary: 'Produire : consommations, entrée du produit, clôture, reliquat' })
  produire(@Param('id') id: string, @Body() dto: ProduireDto, @CurrentUser() user: JwtUser) { return this.service.produire(id, dto, user.id); }

  @Post(':id/rebut') @Roles(...ROLES_ATELIER) @ApiOperation({ summary: 'Mettre au rebut un composant ou du produit' })
  rebut(@Param('id') id: string, @Body() dto: RebutDto, @CurrentUser() user: JwtUser) { return this.service.rebut(id, dto, user.id); }

  @Put(':id/annuler') @Roles(...ROLES_PROD) annuler(@Param('id') id: string) { return this.service.annuler(id); }
  @Put(':id/suspendre') @Roles(...ROLES_PROD) suspendre(@Param('id') id: string, @Body('motif') motif: string) { return this.service.suspendre(id, motif); }
  @Put(':id/reprendre') @Roles(...ROLES_PROD) reprendre(@Param('id') id: string) { return this.service.reprendre(id); }

  @Post(':id/declarations') @Roles(...ROLES_ATELIER)
  declarer(@Param('id') id: string, @Body() dto: DeclarationProductionDto, @CurrentUser() user: JwtUser) { return this.service.declarer(id, dto, user.id); }
  @Post(':id/consommations') @Roles(...ROLES_ATELIER) @ApiOperation({ summary: 'Consommation partielle d\'un composant' })
  consommer(@Param('id') id: string, @Body() dto: ConsommationMpDto, @CurrentUser() user: JwtUser) { return this.service.enregistrerConsommation(id, dto, user.id); }
  @Put(':id/cloturer') @Roles(...ROLES_PROD) @ApiOperation({ summary: 'Compatibilité : produire la quantité finale' })
  cloturer(@Param('id') id: string, @Body() dto: CloturerOFDto, @CurrentUser() user: JwtUser) { return this.service.cloturer(id, dto, user.id); }
}

// ── Module ────────────────────────────────────────────────────────────────────
@ApiTags('production')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('planification')
export class PlanificationController {
  constructor(private readonly service: OrdresFabricationService) {}

  @Get('teintes') @ApiQuery({ name: 'siteId', required: false })
  @ApiOperation({ summary: 'Plasturgie : ordre de passage des couleurs par presse (actuel / proposé clair → foncé)' })
  teintes(@Query('siteId') siteId?: string) { return this.service.sequenceTeintes(siteId); }

  @Put('teintes/appliquer') @Roles(...ROLES_PROD)
  @ApiOperation({ summary: 'Appliquer un ordre de passage : dates prévues enchaînées' })
  appliquer(@Body() dto: OrdreTeintesDto) { return this.service.appliquerOrdreTeintes(dto); }
}

@Module({
  imports: [TypeOrmModule.forFeature([OrdreFabrication, DeclarationProduction, ConsommationMp, Lot, MouvementStock, OfComposant, OfSousProduit]), RhModule],
  controllers: [OrdresFabricationController, PlanificationController],
  providers: [OrdresFabricationService, MrpCommunService],
  exports: [OrdresFabricationService, MrpCommunService],
})
export class OrdresFabricationModule {}
