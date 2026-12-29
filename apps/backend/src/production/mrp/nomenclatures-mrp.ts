import {
  Controller, Get, Post, Put, Delete, Param, Body, Query, UseGuards,
  Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsOptional, IsString, IsNumber, IsIn, IsInt, IsDateString, MaxLength, Min, Max,
  IsArray, ArrayMaxSize, ValidateNested,
  IsBoolean,
} from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import { VersionNomenclature } from '../../database/entities/suivi-production.entity';
import { Nomenclature } from '../../database/entities/production.entity';
import { NomenclatureSousProduit } from '../../database/entities/fabrication.entity';
import { UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../../common/validators/is-uuid';
import { MrpCommunService, arrondi } from './mrp-commun';

// ═══════════════════════════════════════════════════════════════════════════
// Nomenclatures (inspiré d'Odoo mrp.bom) : plusieurs nomenclatures par article,
// séquence, type fabrication / kit / sous-traitance, gamme, sous-produits,
// structure & coûts, cas d'emploi
// ═══════════════════════════════════════════════════════════════════════════

const ROLES = [UserRole.ADMIN, UserRole.RESP_PROD, UserRole.DIRECTEUR];
const TYPES = ['FABRICATION', 'KIT', 'SOUS_TRAITANCE'];
const POLITIQUES = ['FLEXIBLE', 'AVERTISSEMENT', 'STRICT'];

const verifierId = (id: string) => { if (!UUID_PG_REGEX.test(id)) throw new BadRequestException('Identifiant invalide'); };

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class LigneNomenclatureDto {
  @ApiProperty() @IsUuid() composantId: string;
  @ApiProperty() @IsNumber() @Min(0.000001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(10) unite?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) tauxPertePct?: number;
  @ApiProperty({ required: false, description: 'Opération de la gamme où le composant est consommé' }) @IsOptional() @IsUuid() operationId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() substitutId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() sequence?: number;
  @ApiProperty({ required: false, description: 'Matière à colorer : le mélange-maître de la couleur de la variante est ajouté à l\'OF' })
  @IsOptional() @IsBoolean() aColorer?: boolean;
}

export class CreerNomenclatureDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty({ required: false, default: 1, description: 'Quantité produite par la nomenclature' }) @IsOptional() @IsNumber() @Min(0.000001) quantiteBase?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(40) reference?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(150) libelle?: string;
  @ApiProperty({ required: false, enum: TYPES }) @IsOptional() @IsIn(TYPES) type?: string;
  @ApiProperty({ required: false, default: 10 }) @IsOptional() @IsInt() @Min(0) sequence?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() gammeId?: string | null;
  @ApiProperty({ required: false, enum: POLITIQUES }) @IsOptional() @IsIn(POLITIQUES) consommation?: string;
  @ApiProperty({ required: false, enum: ['TOUS', 'PREMIERE_OPERATION'] }) @IsOptional() @IsIn(['TOUS', 'PREMIERE_OPERATION']) disponibiliteRequise?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() fournisseurId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() @Min(0) delaiJours?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateDebut?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateFin?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsString() commentaire?: string;
  @ApiProperty({ required: false, type: [LigneNomenclatureDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => LigneNomenclatureDto)
  lignes?: LigneNomenclatureDto[];
}

export class ModifierNomenclatureDto {
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0.000001) quantiteBase?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(40) reference?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(150) libelle?: string;
  @ApiProperty({ required: false, enum: TYPES }) @IsOptional() @IsIn(TYPES) type?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() @Min(0) sequence?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() gammeId?: string | null;
  @ApiProperty({ required: false, enum: POLITIQUES }) @IsOptional() @IsIn(POLITIQUES) consommation?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsIn(['TOUS', 'PREMIERE_OPERATION']) disponibiliteRequise?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() fournisseurId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsInt() @Min(0) delaiJours?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateDebut?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateFin?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsString() commentaire?: string;
}

export class SousProduitDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty() @IsNumber() @Min(0.000001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() operationId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) partCoutPct?: number;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class NomenclaturesMrpService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly commun: MrpCommunService,
  ) {}

  async lister(f: { articleId?: string; type?: string; statut?: string; recherche?: string }) {
    return this.dataSource.query(`
      SELECT v.id, v.article_id, v.version, v.reference, v.libelle, v.type, v.sequence, v.statut,
             v.quantite_base, v.consommation, v.delai_jours, v.date_debut::text, v.date_fin::text, v.updated_at,
             a.reference AS article_reference, a.designation AS article_designation, a.unite_mesure, a.type AS article_type,
             g.id AS gamme_id, g.code AS gamme_code,
             (SELECT count(*)::int FROM nomenclatures n WHERE n.version_id = v.id AND n.actif) AS nb_composants,
             (SELECT count(*)::int FROM ordres_fabrication o WHERE o.nomenclature_version_id = v.id) AS nb_of,
             (v.id = fn_nomenclature_par_defaut(v.article_id)) AS par_defaut
      FROM versions_nomenclature v
      JOIN articles a ON a.id = v.article_id
      LEFT JOIN gammes g ON g.id = v.gamme_id
      WHERE ($1::uuid IS NULL OR v.article_id = $1)
        AND ($2::text IS NULL OR v.type = $2)
        AND (CASE WHEN $3::text IS NULL THEN v.statut <> 'OBSOLETE' ELSE v.statut = $3 END)
        AND ($4::text IS NULL OR a.reference ILIKE $4 OR a.designation ILIKE $4 OR v.reference ILIKE $4 OR v.libelle ILIKE $4)
      ORDER BY a.reference, v.sequence, v.version DESC
    `, [f.articleId || null, f.type || null, f.statut || null, f.recherche ? `%${f.recherche}%` : null]);
  }

  /** Nomenclatures actives d'un article (choix sur l'OF), la première est celle proposée */
  async parArticle(articleId: string) {
    verifierId(articleId);
    return this.dataSource.query(`
      SELECT v.id, v.version, v.reference, v.libelle, v.type, v.sequence, v.quantite_base, v.gamme_id, v.consommation,
             g.code AS gamme_code, (v.id = fn_nomenclature_par_defaut($1)) AS par_defaut,
             (v.article_id <> $1) AS du_modele, m.reference AS modele_reference,
             EXISTS (SELECT 1 FROM nomenclatures n WHERE n.version_id = v.id AND n.actif AND n.a_colorer) AS avec_colorant
      FROM versions_nomenclature v LEFT JOIN gammes g ON g.id = v.gamme_id
      JOIN articles m ON m.id = v.article_id
      WHERE (v.article_id = $1 OR v.article_id = (SELECT modele_id FROM articles WHERE id = $1)) AND v.statut = 'VALIDEE'
      ORDER BY (v.article_id = $1) DESC, v.sequence, v.version DESC
    `, [articleId]);
  }

  async trouver(id: string, em: EntityManager = this.dataSource.manager) {
    verifierId(id);
    const v = await em.findOne(VersionNomenclature, { where: { id }, relations: ['article', 'gamme', 'gamme.operations', 'gamme.operations.posteCharge'] });
    if (!v) throw new NotFoundException('Nomenclature introuvable');
    const lignes = await em.find(Nomenclature, {
      where: { versionId: id, actif: true },
      relations: ['composant', 'operation', 'substitut'],
      order: { sequence: 'ASC' },
    });
    const sousProduits = await em.find(NomenclatureSousProduit, { where: { versionId: id }, relations: ['article', 'operation'] });
    const [stats] = await em.query(`
      SELECT (SELECT count(*)::int FROM ordres_fabrication WHERE nomenclature_version_id = $1) AS nb_of,
             (SELECT count(*)::int FROM ordres_fabrication WHERE nomenclature_version_id = $1 AND statut NOT IN ('CLOS','ANNULE')) AS nb_of_actifs,
             ($1 = fn_nomenclature_par_defaut($2)) AS par_defaut
    `, [id, v.articleId]);
    const autres = await em.query(`
      SELECT id, version, libelle, statut, sequence FROM versions_nomenclature
      WHERE article_id = $1 AND id <> $2 ORDER BY sequence, version DESC
    `, [v.articleId, id]);
    if (v.gamme?.operations) v.gamme.operations.sort((a, b) => a.numeroOp - b.numeroOp);
    return { ...v, lignes, sousProduits, nbOf: stats.nb_of, nbOfActifs: stats.nb_of_actifs, parDefaut: stats.par_defaut, autresNomenclatures: autres };
  }

  async creer(dto: CreerNomenclatureDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const [a] = await em.query('SELECT id, reference, fabrique, modele_id FROM articles WHERE id = $1', [dto.articleId]);
      if (!a) throw new NotFoundException('Article introuvable');
      if ((dto.type ?? 'FABRICATION') === 'FABRICATION' && !a.fabrique) {
        throw new BadRequestException(`${a.reference} n'est pas un article fabriqué : cochez « Fabriqué » sur sa fiche (produit fini ou semi-fini)`);
      }
      if (dto.gammeId) await this.verifierGamme(em, dto.gammeId);
      const [{ n }] = await em.query('SELECT COALESCE(MAX(version), 0) + 1 AS n FROM versions_nomenclature WHERE article_id = $1', [dto.articleId]);
      const { lignes, dateDebut, dateFin, ...entete } = dto;
      const v = await em.save(VersionNomenclature, em.create(VersionNomenclature, {
        ...entete as any,
        version: Number(n),
        libelle: dto.libelle || `Nomenclature ${a.reference} v${n}`,
        quantiteBase: dto.quantiteBase ?? 1,
        statut: 'BROUILLON',
        dateDebut: dateDebut ? new Date(dateDebut) : null,
        dateFin: dateFin ? new Date(dateFin) : null,
        createdBy: userId,
      }));
      for (const l of lignes ?? []) await this.insererLigne(em, v, l);
      return this.trouver(v.id, em);
    });
  }

  async modifier(id: string, dto: ModifierNomenclatureDto) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id, true);
      if (dto.gammeId) await this.verifierGamme(em, dto.gammeId);
      if (dto.gammeId !== undefined && dto.gammeId !== v.gammeId) {
        // Changer de gamme : les liens « consommé à l'opération » de l'ancienne gamme n'ont plus de sens
        await em.query('UPDATE nomenclatures SET operation_id = NULL WHERE version_id = $1', [id]);
        await em.query('UPDATE nomenclature_sous_produits SET operation_id = NULL WHERE version_id = $1', [id]);
      }
      const { dateDebut, dateFin, ...reste } = dto;
      await em.update(VersionNomenclature, id, {
        ...reste as any,
        ...(dateDebut !== undefined ? { dateDebut: dateDebut ? new Date(dateDebut) : null } : {}),
        ...(dateFin !== undefined ? { dateFin: dateFin ? new Date(dateFin) : null } : {}),
      });
      return this.trouver(id, em);
    });
  }

  async ajouterLigne(id: string, dto: LigneNomenclatureDto) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id, true);
      await this.insererLigne(em, v, dto);
      await em.update(VersionNomenclature, id, { updatedAt: new Date() });
      return this.trouver(id, em);
    });
  }

  async modifierLigne(id: string, ligneId: string, dto: LigneNomenclatureDto) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id, true);
      const l = await em.findOne(Nomenclature, { where: { id: ligneId, versionId: id } });
      if (!l) throw new NotFoundException('Ligne introuvable');
      if (dto.composantId !== l.composantId) await this.verifierCycle(em, v.articleId, dto.composantId);
      if (dto.operationId) await this.verifierOperation(em, v, dto.operationId);
      await em.update(Nomenclature, ligneId, {
        composantId: dto.composantId, quantite: dto.quantite,
        ...(dto.unite !== undefined ? { unite: dto.unite } : {}),
        ...(dto.tauxPertePct !== undefined ? { tauxPertePct: dto.tauxPertePct } : {}),
        ...(dto.operationId !== undefined ? { operationId: dto.operationId as any } : {}),
        ...(dto.substitutId !== undefined ? { substitutId: dto.substitutId as any } : {}),
        ...(dto.sequence !== undefined ? { sequence: dto.sequence } : {}),
        ...(dto.aColorer !== undefined ? { aColorer: dto.aColorer } : {}),
      });
      return this.trouver(id, em);
    });
  }

  async supprimerLigne(id: string, ligneId: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      // Désactivation (historique conservé pour les OF déjà générés)
      const r = await em.update(Nomenclature, { id: ligneId, versionId: id }, { actif: false, dateFin: new Date() });
      if (!r.affected) throw new NotFoundException('Ligne introuvable');
      return this.trouver(id, em);
    });
  }

  async ajouterSousProduit(id: string, dto: SousProduitDto) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id, true);
      if (dto.articleId === v.articleId) throw new BadRequestException('Le sous-produit ne peut pas être le produit fabriqué');
      if (dto.operationId) await this.verifierOperation(em, v, dto.operationId);
      await em.insert(NomenclatureSousProduit, {
        versionId: id, articleId: dto.articleId, quantite: dto.quantite,
        operationId: dto.operationId ?? null, partCoutPct: dto.partCoutPct ?? 0,
      });
      const [{ total }] = await em.query('SELECT COALESCE(SUM(part_cout_pct), 0) AS total FROM nomenclature_sous_produits WHERE version_id = $1', [id]);
      if (Number(total) >= 100) throw new BadRequestException('La part de coût des sous-produits doit rester inférieure à 100 %');
      return this.trouver(id, em);
    });
  }

  async supprimerSousProduit(id: string, spId: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      await em.delete(NomenclatureSousProduit, { id: spId, versionId: id });
      return this.trouver(id, em);
    });
  }

  /** Brouillon ou archivée → active (utilisable par les OF) */
  async activer(id: string) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id);
      const [{ n }] = await em.query('SELECT count(*)::int AS n FROM nomenclatures WHERE version_id = $1 AND actif', [id]);
      if (!n) throw new BadRequestException('Ajoutez au moins un composant avant d\'activer la nomenclature');
      if (v.type === 'SOUS_TRAITANCE' && !v.fournisseurId) throw new BadRequestException('Choisissez le sous-traitant');
      await em.update(VersionNomenclature, id, { statut: 'VALIDEE' });
      return this.trouver(id, em);
    });
  }

  async archiver(id: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id);
      await em.update(VersionNomenclature, id, { statut: 'OBSOLETE' });
      return this.trouver(id, em);
    });
  }

  /** Copie (nouvelle version brouillon) : lignes, sous-produits, paramètres */
  async dupliquer(id: string, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id);
      const [{ n }] = await em.query('SELECT COALESCE(MAX(version), 0) + 1 AS n FROM versions_nomenclature WHERE article_id = $1', [v.articleId]);
      const copie = await em.save(VersionNomenclature, em.create(VersionNomenclature, {
        articleId: v.articleId, version: Number(n), quantiteBase: v.quantiteBase, statut: 'BROUILLON',
        reference: v.reference, libelle: `${v.libelle || 'Nomenclature'} (copie)`.slice(0, 150), type: v.type,
        sequence: v.sequence + 1, gammeId: v.gammeId, consommation: v.consommation,
        disponibiliteRequise: v.disponibiliteRequise, fournisseurId: v.fournisseurId, delaiJours: v.delaiJours,
        commentaire: `Copie de la version ${v.version}`, createdBy: userId,
      }));
      await em.query(`
        INSERT INTO nomenclatures (article_parent, composant_id, quantite, unite, niveau, type_lien, taux_perte_pct,
                                   operation_id, substitut_id, date_debut, actif, version_id, sequence)
        SELECT article_parent, composant_id, quantite, unite, niveau, type_lien, taux_perte_pct,
               operation_id, substitut_id, CURRENT_DATE, true, $2, sequence
        FROM nomenclatures WHERE version_id = $1 AND actif
      `, [id, copie.id]);
      await em.query(`
        INSERT INTO nomenclature_sous_produits (version_id, article_id, quantite, operation_id, part_cout_pct)
        SELECT $2, article_id, quantite, operation_id, part_cout_pct FROM nomenclature_sous_produits WHERE version_id = $1
      `, [id, copie.id]);
      return this.trouver(copie.id, em);
    });
  }

  async supprimer(id: string) {
    return this.dataSource.transaction(async (em) => {
      const v = await this.charger(em, id);
      if (v.statut !== 'BROUILLON') throw new BadRequestException('Seule une nomenclature brouillon peut être supprimée (sinon : archiver)');
      const [{ n }] = await em.query('SELECT count(*)::int AS n FROM ordres_fabrication WHERE nomenclature_version_id = $1', [id]);
      if (n) throw new BadRequestException('Nomenclature utilisée par des OF : archivez-la');
      await em.query('UPDATE of_composants SET ligne_nomenclature_id = NULL WHERE ligne_nomenclature_id IN (SELECT id FROM nomenclatures WHERE version_id = $1)', [id]);
      await em.query('DELETE FROM nomenclatures WHERE version_id = $1', [id]);
      await em.delete(VersionNomenclature, id);
      return { ok: true };
    });
  }

  /**
   * Structure & coûts (aperçu Odoo) : arbre des composants pour une quantité,
   * avec les sous-ensembles fabriqués (leur nomenclature par défaut), le coût des
   * composants et des opérations, la disponibilité et le délai.
   */
  async apercu(id: string, quantite = 1, siteId?: string) {
    verifierId(id);
    const em = this.dataSource.manager;
    const noeud = async (bomId: string, qte: number, profondeur: number, chemin: string[]): Promise<any> => {
      const [b] = await em.query(`
        SELECT v.id, v.article_id, v.quantite_base, v.type, v.gamme_id, v.delai_jours, v.libelle, v.version, a.reference, a.designation
        FROM versions_nomenclature v JOIN articles a ON a.id = v.article_id WHERE v.id = $1
      `, [bomId]);
      if (!b) throw new NotFoundException('Nomenclature introuvable');
      const facteur = qte / Number(b.quantite_base);

      const operations = b.gamme_id ? (await em.query(`
        SELECT og.numero_op, og.libelle, og.temps_preparation, og.temps_unitaire, og.temps_nettoyage,
               p.code AS poste, p.cout_horaire
        FROM operations_gamme og JOIN postes_charge p ON p.id = og.poste_charge_id
        WHERE og.gamme_id = $1 ORDER BY og.numero_op
      `, [b.gamme_id])).map((o: any) => {
        const minutes = Number(o.temps_preparation) + Number(o.temps_unitaire) * qte + Number(o.temps_nettoyage);
        return { numeroOp: o.numero_op, libelle: o.libelle, poste: o.poste, minutes: arrondi(minutes, 1), cout: arrondi(minutes / 60 * Number(o.cout_horaire), 2) };
      }) : [];

      const lignes: any[] = await em.query(`
        SELECT n.id, n.composant_id, n.qte_avec_perte, n.unite, a.reference, a.designation, a.unite_mesure, a.type,
               a.cump, a.prix_achat_std, a.delai_reappro_jours,
               COALESCE((SELECT SUM(m.quantite * m.sens) FROM mouvements_stock m
                         WHERE m.article_id = n.composant_id AND m.type_mouvement <> 'RESERVATION'
                           AND ($2::uuid IS NULL OR m.site_id = $2)), 0) AS stock
        FROM nomenclatures n JOIN articles a ON a.id = n.composant_id
        WHERE n.version_id = $1 AND n.actif ORDER BY n.sequence, a.reference
      `, [bomId, siteId || null]);

      const composants = [];
      for (const l of lignes) {
        const besoin = arrondi(Number(l.qte_avec_perte) * facteur);
        const sousBom = profondeur < 6 && !chemin.includes(l.composant_id)
          ? await this.commun.nomenclatureParDefaut(l.composant_id, em) : null;
        let enfant: any = null;
        let coutUnitaire = Number(l.cump) > 0 ? Number(l.cump) : Number(l.prix_achat_std || 0);
        let cout = arrondi(besoin * coutUnitaire, 2);
        let delai = Number(l.delai_reappro_jours || 0);
        if (sousBom) {
          enfant = await noeud(sousBom.id, besoin, profondeur + 1, [...chemin, l.composant_id]);
          cout = enfant.coutTotal; coutUnitaire = besoin > 0 ? arrondi(cout / besoin, 4) : 0; delai = enfant.delai;
        }
        composants.push({
          ligneId: l.id, articleId: l.composant_id, reference: l.reference, designation: l.designation, type: l.type,
          unite: l.unite || l.unite_mesure, quantite: besoin, stock: Number(l.stock),
          disponible: Number(l.stock) + 1e-9 >= besoin, coutUnitaire, cout, delai,
          sousNomenclature: enfant ? { id: sousBom.id, type: sousBom.type } : null, enfant,
        });
      }
      const coutComposants = arrondi(composants.reduce((s, c) => s + c.cout, 0), 2);
      const coutOperations = arrondi(operations.reduce((s: number, o: any) => s + o.cout, 0), 2);
      const coutTotal = arrondi(coutComposants + coutOperations, 2);
      const delai = Number(b.delai_jours || 0) + Math.max(0, ...composants.map((c) => c.delai));
      return {
        nomenclatureId: b.id, articleId: b.article_id, reference: b.reference, designation: b.designation,
        libelle: b.libelle, version: b.version, type: b.type, quantite: qte,
        composants, operations, coutComposants, coutOperations, coutTotal,
        coutUnitaire: qte > 0 ? arrondi(coutTotal / qte, 4) : 0,
        delai, faisable: composants.every((c) => c.disponible || (c.enfant && c.enfant.faisable)),
      };
    };
    const [b] = await em.query('SELECT article_id FROM versions_nomenclature WHERE id = $1', [id]);
    if (!b) throw new NotFoundException('Nomenclature introuvable');
    return noeud(id, quantite, 0, [b.article_id]);
  }

  /** Cas d'emploi : nomenclatures dans lesquelles l'article est composant */
  async casEmploi(articleId: string) {
    verifierId(articleId);
    return this.dataSource.query(`
      SELECT v.id, v.version, v.libelle, v.statut, v.type, n.quantite, n.unite,
             a.reference AS parent_reference, a.designation AS parent_designation
      FROM nomenclatures n
      JOIN versions_nomenclature v ON v.id = n.version_id
      JOIN articles a ON a.id = v.article_id
      WHERE n.composant_id = $1 AND n.actif AND v.statut <> 'OBSOLETE'
      ORDER BY a.reference, v.sequence
    `, [articleId]);
  }

  // ── Interne ────────────────────────────────────────────────────────────────
  private async charger(em: EntityManager, id: string, modifiable = false) {
    verifierId(id);
    const v = await em.findOne(VersionNomenclature, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!v) throw new NotFoundException('Nomenclature introuvable');
    if (modifiable && v.statut === 'OBSOLETE') throw new BadRequestException('Nomenclature archivée : réactivez-la ou dupliquez-la pour la modifier');
    return v;
  }

  private async verifierGamme(em: EntityManager, gammeId: string) {
    const [g] = await em.query('SELECT id FROM gammes WHERE id = $1', [gammeId]);
    if (!g) throw new NotFoundException('Gamme introuvable');
  }

  private async verifierOperation(em: EntityManager, v: VersionNomenclature, operationId: string) {
    const [o] = await em.query('SELECT gamme_id FROM operations_gamme WHERE id = $1', [operationId]);
    if (!o) throw new NotFoundException('Opération introuvable');
    if (o.gamme_id !== v.gammeId) throw new BadRequestException('L\'opération doit appartenir à la gamme de la nomenclature');
  }

  /** Anti-cycle : le composant (et ses propres nomenclatures) ne doit pas contenir l'article fabriqué */
  private async verifierCycle(em: EntityManager, articleId: string, composantId: string) {
    if (articleId === composantId) throw new BadRequestException('Un article ne peut pas être son propre composant');
    const [c] = await em.query(`
      WITH RECURSIVE chemin(article, profondeur) AS (
        SELECT n.composant_id, 1 FROM nomenclatures n
        JOIN versions_nomenclature v ON v.id = n.version_id
        WHERE n.article_parent = $1 AND n.actif AND v.statut <> 'OBSOLETE'
        UNION
        SELECT n.composant_id, c.profondeur + 1 FROM nomenclatures n
        JOIN versions_nomenclature v ON v.id = n.version_id
        JOIN chemin c ON c.article = n.article_parent
        WHERE n.actif AND v.statut <> 'OBSOLETE' AND c.profondeur < 20
      )
      SELECT 1 AS cycle FROM chemin WHERE article = $2 LIMIT 1
    `, [composantId, articleId]);
    if (c) throw new BadRequestException('Ce composant contient déjà l\'article fabriqué : la nomenclature serait circulaire');
  }

  private async insererLigne(em: EntityManager, v: VersionNomenclature, dto: LigneNomenclatureDto) {
    const [a] = await em.query('SELECT unite_mesure FROM articles WHERE id = $1', [dto.composantId]);
    if (!a) throw new NotFoundException('Composant introuvable');
    await this.verifierCycle(em, v.articleId, dto.composantId);
    if (dto.operationId) await this.verifierOperation(em, v, dto.operationId);
    const [{ s }] = await em.query('SELECT COALESCE(MAX(sequence), 0) + 10 AS s FROM nomenclatures WHERE version_id = $1', [v.id]);
    await em.insert(Nomenclature, {
      articleParent: v.articleId, composantId: dto.composantId, quantite: dto.quantite,
      unite: dto.unite || a.unite_mesure, tauxPertePct: dto.tauxPertePct ?? 0,
      operationId: dto.operationId ?? undefined, substitutId: dto.substitutId ?? undefined,
      versionId: v.id, sequence: dto.sequence ?? Number(s), actif: true, aColorer: dto.aColorer ?? false,
    } as any);
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('production')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('mrp/nomenclatures')
export class NomenclaturesMrpController {
  constructor(private readonly service: NomenclaturesMrpService) {}

  @Get()
  @ApiQuery({ name: 'articleId', required: false }) @ApiQuery({ name: 'type', required: false })
  @ApiQuery({ name: 'statut', required: false, description: 'BROUILLON, VALIDEE, OBSOLETE (défaut : non archivées)' })
  @ApiQuery({ name: 'recherche', required: false })
  @ApiOperation({ summary: 'Nomenclatures (plusieurs par article possibles)' })
  lister(@Query('articleId') articleId?: string, @Query('type') type?: string, @Query('statut') statut?: string, @Query('recherche') recherche?: string) {
    return this.service.lister({ articleId, type, statut, recherche });
  }

  @Get('cas-emploi') @ApiQuery({ name: 'articleId' }) @ApiOperation({ summary: 'Nomenclatures utilisant un composant' })
  casEmploi(@Query('articleId') articleId: string) { return this.service.casEmploi(articleId); }

  @Get('article/:articleId') @ApiOperation({ summary: 'Nomenclatures actives d\'un article, la proposée en premier' })
  parArticle(@Param('articleId') articleId: string) { return this.service.parArticle(articleId); }

  @Get(':id') trouver(@Param('id') id: string) { return this.service.trouver(id); }

  @Get(':id/apercu')
  @ApiQuery({ name: 'quantite', required: false, type: Number }) @ApiQuery({ name: 'siteId', required: false })
  @ApiOperation({ summary: 'Structure & coûts : arbre multi-niveaux, coût, disponibilité, délai' })
  apercu(@Param('id') id: string, @Query('quantite') quantite?: string, @Query('siteId') siteId?: string) {
    const q = Number(quantite) > 0 ? Number(quantite) : 1;
    if (siteId && !UUID_PG_REGEX.test(siteId)) throw new BadRequestException('Site invalide');
    return this.service.apercu(id, q, siteId || undefined);
  }

  @Post() @Roles(...ROLES) creer(@Body() dto: CreerNomenclatureDto, @CurrentUser() u: JwtUser) { return this.service.creer(dto, u.id); }
  @Put(':id') @Roles(...ROLES) modifier(@Param('id') id: string, @Body() dto: ModifierNomenclatureDto) { return this.service.modifier(id, dto); }
  @Delete(':id') @Roles(...ROLES) supprimer(@Param('id') id: string) { return this.service.supprimer(id); }

  @Post(':id/lignes') @Roles(...ROLES)
  ajouterLigne(@Param('id') id: string, @Body() dto: LigneNomenclatureDto) { return this.service.ajouterLigne(id, dto); }
  @Put(':id/lignes/:ligneId') @Roles(...ROLES)
  modifierLigne(@Param('id') id: string, @Param('ligneId') ligneId: string, @Body() dto: LigneNomenclatureDto) { return this.service.modifierLigne(id, ligneId, dto); }
  @Delete(':id/lignes/:ligneId') @Roles(...ROLES)
  supprimerLigne(@Param('id') id: string, @Param('ligneId') ligneId: string) { return this.service.supprimerLigne(id, ligneId); }

  @Post(':id/sous-produits') @Roles(...ROLES)
  ajouterSousProduit(@Param('id') id: string, @Body() dto: SousProduitDto) { return this.service.ajouterSousProduit(id, dto); }
  @Delete(':id/sous-produits/:spId') @Roles(...ROLES)
  supprimerSousProduit(@Param('id') id: string, @Param('spId') spId: string) { return this.service.supprimerSousProduit(id, spId); }

  @Put(':id/activer') @Roles(...ROLES) activer(@Param('id') id: string) { return this.service.activer(id); }
  @Put(':id/archiver') @Roles(...ROLES) archiver(@Param('id') id: string) { return this.service.archiver(id); }
  @Post(':id/dupliquer') @Roles(...ROLES) dupliquer(@Param('id') id: string, @CurrentUser() u: JwtUser) { return this.service.dupliquer(id, u.id); }
}
