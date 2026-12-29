import {
  Controller, Get, Post, Put, Delete, Param, Body, Query, UseGuards,
  Injectable, NotFoundException, BadRequestException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsOptional, IsString, IsNumber, IsDateString, MaxLength, Min, Max, IsIn,
  IsArray, ArrayMinSize, ArrayMaxSize, ValidateNested,
} from 'class-validator';
import { DataSource, EntityManager } from 'typeorm';
import { Facture, LigneFacture, Reglement, MODES_REGLEMENT } from '../database/entities/vente.entity';
import { UserRole } from '../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../common/validators/is-uuid';
import { VentesCommunService, totauxDocument, montantLigneHt, aujourdhui, ajouterJours, arrondi2 } from './ventes-commun';

const ROLES_FACTURATION = [UserRole.ADMIN, UserRole.DIRECTEUR, UserRole.COMMERCIAL];

const verifierId = (id: string) => {
  if (!UUID_PG_REGEX.test(id)) throw new BadRequestException('Identifiant invalide');
};

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class FactureDepuisBlDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUuid({ each: true }) blIds: string[];
}

export class FactureDepuisCommandeDto {
  @ApiProperty() @IsUuid() commandeId: string;
  @ApiProperty({ required: false, description: 'Pourcentage à facturer (acompte), 100 = tout le reste' })
  @IsOptional() @IsNumber() @Min(1) @Max(100) pourcentage?: number;
}

export class LigneFactureDto {
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() articleId?: string;
  @ApiProperty({ required: false, description: 'Obligatoire sans article' }) @IsOptional() @IsString() @MaxLength(200) designation?: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) prixUnitaire?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) remisePct?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) @Max(100) tauxTva?: number;
}

export class CreerFactureDto {
  @ApiProperty() @IsUuid() clientId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() notes?: string;
  @ApiProperty({ required: false, type: [LigneFactureDto] })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LigneFactureDto)
  lignes?: LigneFactureDto[];
}

export class ModifierFactureDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() notes?: string;
}

export class EmettreFactureDto {
  @ApiProperty({ required: false, description: 'Aujourd\'hui si absent' }) @IsOptional() @IsDateString() dateFacture?: string;
}

export class LigneAvoirDto {
  @ApiProperty() @IsUuid() ligneFactureId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
}

export class CreerAvoirDto {
  @ApiProperty({ required: false, type: [LigneAvoirDto], description: 'Toutes les lignes si absent (avoir total)' })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => LigneAvoirDto)
  lignes?: LigneAvoirDto[];
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(500) motif?: string;
}

export class ReglementDto {
  @ApiProperty() @IsNumber() @Min(0.01) montant: number;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateReglement?: string;
  @ApiProperty({ enum: MODES_REGLEMENT }) @IsIn(MODES_REGLEMENT as unknown as string[]) mode: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(60) reference?: string;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class FacturesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly commun: VentesCommunService,
  ) {}

  async lister(f: { statut?: string; clientId?: string; type?: string; enRetard?: boolean; recherche?: string }) {
    const qb = this.dataSource.getRepository(Facture).createQueryBuilder('f')
      .leftJoinAndSelect('f.client', 'client')
      .leftJoinAndSelect('f.commande', 'commande')
      .leftJoinAndSelect('f.factureOrigine', 'origine')
      .orderBy('f.dateFacture', 'DESC', 'NULLS FIRST')
      .addOrderBy('f.createdAt', 'DESC')
      .take(500);
    if (f.statut === 'A_REGLER') qb.andWhere(`f.statut IN ('EMISE','PARTIELLEMENT_PAYEE')`);
    else if (f.statut) qb.andWhere('f.statut = :s', { s: f.statut });
    if (f.clientId) qb.andWhere('f.client_id = :c', { c: f.clientId });
    if (f.type) qb.andWhere('f.type = :t', { t: f.type });
    if (f.enRetard) qb.andWhere(`f.statut IN ('EMISE','PARTIELLEMENT_PAYEE') AND f.type = 'FACTURE' AND f.date_echeance < :j`, { j: aujourdhui() });
    if (f.recherche) qb.andWhere('(f.reference ILIKE :r OR client.raison_sociale ILIKE :r OR commande.reference ILIKE :r)', { r: `%${f.recherche}%` });
    const liste = await qb.getMany();
    const j = aujourdhui();
    return liste.map((x) => this.enrichir(x, j));
  }

  private enrichir(f: Facture, j = aujourdhui()) {
    const reste = arrondi2(Number(f.montantTtc) - Number(f.montantRegle));
    const ouverte = ['EMISE', 'PARTIELLEMENT_PAYEE'].includes(f.statut);
    const joursRetard = ouverte && f.type === 'FACTURE' && f.dateEcheance && f.dateEcheance < j
      ? Math.round((+new Date(`${j}T12:00:00`) - +new Date(`${f.dateEcheance}T12:00:00`)) / 86_400_000) : 0;
    return { ...f, resteARegler: ouverte ? reste : 0, joursRetard };
  }

  async trouver(id: string, em: EntityManager = this.dataSource.manager) {
    verifierId(id);
    const f = await em.findOne(Facture, {
      where: { id }, relations: ['client', 'commande', 'factureOrigine', 'lignes', 'lignes.article', 'lignes.ligneBl', 'lignes.ligneBl.bl', 'reglements'],
    });
    if (!f) throw new NotFoundException('Facture introuvable');
    f.lignes.sort((a, b) => a.numLigne - b.numLigne);
    f.reglements.sort((a, b) => a.dateReglement.localeCompare(b.dateReglement));
    const avoirs = await em.query(
      `SELECT id, reference, statut, date_facture::text AS date_facture, montant_ttc FROM factures WHERE facture_origine_id = $1 ORDER BY created_at`, [id]);
    const t = totauxDocument(f.lignes.map((l) => ({ quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));
    const bls = [...new Map(f.lignes.filter((l) => l.ligneBl?.bl).map((l) => [l.ligneBl.bl.id, { id: l.ligneBl.bl.id, reference: l.ligneBl.bl.reference, dateExpedition: l.ligneBl.bl.dateExpedition }])).values()];
    return { ...this.enrichir(f), avoirs, ventilationTva: t.ventilation, bonsLivraison: bls };
  }

  /** Lignes de BL expédiés / livrés pas encore facturées, regroupées par BL */
  async aFacturer(clientId?: string) {
    const lignes: any[] = await this.dataSource.query(`
      SELECT b.id AS bl_id, b.reference AS bl_reference, b.statut AS bl_statut, b.date_expedition::text AS date_expedition,
             c.id AS commande_id, c.reference AS commande_reference,
             cl.id AS client_id, cl.code AS client_code, cl.raison_sociale,
             lb.id AS ligne_bl_id, lb.quantite, a.reference AS article_reference, a.designation,
             lc.prix_unitaire, lc.remise_pct, lc.taux_tva
      FROM lignes_bl lb
      JOIN bons_livraison b ON b.id = lb.bl_id
      JOIN commandes_clients c ON c.id = b.commande_id
      JOIN clients cl ON cl.id = c.client_id
      JOIN articles a ON a.id = lb.article_id
      LEFT JOIN lignes_commande_client lc ON lc.id = lb.ligne_commande_id
      WHERE b.statut IN ('EXPEDIE','LIVRE')
        AND NOT EXISTS (SELECT 1 FROM lignes_facture lf WHERE lf.ligne_bl_id = lb.id)
        AND ($1::uuid IS NULL OR cl.id = $1)
      ORDER BY cl.raison_sociale, b.date_expedition, b.reference
    `, [clientId ?? null]);

    const parBl = new Map<string, any>();
    for (const l of lignes) {
      if (!parBl.has(l.bl_id)) {
        parBl.set(l.bl_id, {
          blId: l.bl_id, reference: l.bl_reference, statut: l.bl_statut, dateExpedition: l.date_expedition,
          commande: { id: l.commande_id, reference: l.commande_reference },
          client: { id: l.client_id, code: l.client_code, raisonSociale: l.raison_sociale },
          montantHt: 0, sansPrix: false, lignes: [],
        });
      }
      const g = parBl.get(l.bl_id);
      const ht = l.prix_unitaire != null ? montantLigneHt(l.quantite, l.prix_unitaire, l.remise_pct) : 0;
      if (l.prix_unitaire == null) g.sansPrix = true;
      g.montantHt = arrondi2(g.montantHt + ht);
      g.lignes.push({ ligneBlId: l.ligne_bl_id, article: l.article_reference, designation: l.designation, quantite: Number(l.quantite), montantHt: ht });
    }
    return [...parBl.values()];
  }

  /** Facture brouillon regroupant un ou plusieurs BL d'un même client */
  async depuisBl(dto: FactureDepuisBlDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const bls: any[] = await em.query(`
        SELECT b.id, b.reference, b.statut, c.id AS commande_id, c.client_id
        FROM bons_livraison b JOIN commandes_clients c ON c.id = b.commande_id
        WHERE b.id = ANY($1::uuid[]) FOR UPDATE OF b
      `, [dto.blIds]);
      if (bls.length !== new Set(dto.blIds).size) throw new NotFoundException('BL introuvable');
      const clients = new Set(bls.map((b) => b.client_id));
      if (clients.size > 1) throw new BadRequestException('Les BL doivent concerner le même client');
      const nonExpedie = bls.find((b) => !['EXPEDIE', 'LIVRE'].includes(b.statut));
      if (nonExpedie) throw new BadRequestException(`${nonExpedie.reference} n'est pas encore expédié`);

      const lignes: any[] = await em.query(`
        SELECT lb.id, lb.article_id, lb.quantite, lb.ligne_commande_id, b.reference AS bl_reference,
               a.designation, lc.prix_unitaire, lc.remise_pct, lc.taux_tva
        FROM lignes_bl lb
        JOIN bons_livraison b ON b.id = lb.bl_id
        JOIN articles a ON a.id = lb.article_id
        LEFT JOIN lignes_commande_client lc ON lc.id = lb.ligne_commande_id
        WHERE lb.bl_id = ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM lignes_facture lf WHERE lf.ligne_bl_id = lb.id)
        ORDER BY b.reference, lb.id
      `, [dto.blIds]);
      if (!lignes.length) throw new BadRequestException('Ces BL sont déjà entièrement facturés');

      const clientId = bls[0].client_id;
      const commandes = new Set(bls.map((b) => b.commande_id));
      const f = await em.save(Facture, em.create(Facture, {
        type: 'FACTURE', statut: 'BROUILLON', clientId,
        commandeId: commandes.size === 1 ? bls[0].commande_id : null,
        notes: `Livraison${bls.length > 1 ? 's' : ''} : ${bls.map((b) => b.reference).join(', ')}`,
        createdBy: userId,
      }));
      let n = 0;
      for (const l of lignes) {
        n += 10;
        // Ligne de BL sans ligne de commande (saisie libre) : prix proposé par les tarifs
        const prix = l.prix_unitaire == null ? await this.commun.prixPropose(l.article_id, clientId, Number(l.quantite), em) : null;
        const pu = prix ? prix.prixUnitaire : Number(l.prix_unitaire);
        const remise = prix ? prix.remisePct : Number(l.remise_pct);
        await em.insert(LigneFacture, {
          factureId: f.id, numLigne: n, articleId: l.article_id, designation: l.designation,
          quantite: l.quantite, prixUnitaire: pu, remisePct: remise,
          tauxTva: prix ? prix.tauxTva : Number(l.taux_tva),
          montantHt: montantLigneHt(l.quantite, pu, remise),
          ligneBlId: l.id, ligneCommandeId: l.ligne_commande_id,
        });
      }
      await this.recalculer(em, f.id);
      return this.trouver(f.id, em);
    });
  }

  /** Facture du reste à facturer d'une commande (prestations, facturation à la commande, acompte en %) */
  async depuisCommande(dto: FactureDepuisCommandeDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const [cc] = await em.query('SELECT id, reference, client_id, statut FROM commandes_clients WHERE id = $1 FOR UPDATE', [dto.commandeId]);
      if (!cc) throw new NotFoundException('Commande introuvable');
      if (cc.statut === 'ANNULEE') throw new BadRequestException('Commande annulée');
      const lignes: any[] = await em.query(`
        SELECT l.id, l.article_id, a.designation, l.quantite_commandee, l.prix_unitaire, l.remise_pct, l.taux_tva,
               COALESCE((SELECT SUM(lf.quantite)
                         FROM lignes_facture lf JOIN factures f ON f.id = lf.facture_id
                         WHERE lf.ligne_commande_id = l.id AND f.type = 'FACTURE' AND f.statut <> 'ANNULEE'), 0) AS facturee
        FROM lignes_commande_client l JOIN articles a ON a.id = l.article_id
        WHERE l.commande_id = $1 ORDER BY l.num_ligne
      `, [cc.id]);
      const pct = dto.pourcentage ?? 100;
      const aFacturer = lignes
        .map((l) => ({ ...l, reste: Number(l.quantite_commandee) - Number(l.facturee) }))
        .filter((l) => l.reste > 1e-9);
      if (!aFacturer.length) throw new BadRequestException('Commande déjà entièrement facturée');

      const f = await em.save(Facture, em.create(Facture, {
        type: 'FACTURE', statut: 'BROUILLON', clientId: cc.client_id, commandeId: cc.id,
        notes: pct < 100 ? `Acompte de ${pct} % sur la commande ${cc.reference}` : `Commande ${cc.reference}`,
        createdBy: userId,
      }));
      let n = 0;
      for (const l of aFacturer) {
        n += 10;
        // Acompte : la quantité reste celle de la commande, le prix est proratisé (lien commande non porté)
        const quantite = Number(l.reste);
        const pu = pct < 100 ? arrondi2(Number(l.prix_unitaire) * pct / 100) : Number(l.prix_unitaire);
        await em.insert(LigneFacture, {
          factureId: f.id, numLigne: n, articleId: l.article_id,
          designation: pct < 100 ? `Acompte ${pct} % — ${l.designation}` : l.designation,
          quantite, prixUnitaire: pu, remisePct: l.remise_pct, tauxTva: l.taux_tva,
          montantHt: montantLigneHt(quantite, pu, l.remise_pct),
          ligneCommandeId: pct < 100 ? null : l.id,
        });
      }
      await this.recalculer(em, f.id);
      return this.trouver(f.id, em);
    });
  }

  async creer(dto: CreerFactureDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const [c] = await em.query('SELECT id FROM clients WHERE id = $1', [dto.clientId]);
      if (!c) throw new NotFoundException('Client introuvable');
      const f = await em.save(Facture, em.create(Facture, {
        type: 'FACTURE', statut: 'BROUILLON', clientId: dto.clientId, notes: dto.notes, createdBy: userId,
      }));
      for (const l of dto.lignes ?? []) await this.insererLigne(em, f, l);
      await this.recalculer(em, f.id);
      return this.trouver(f.id, em);
    });
  }

  async modifier(id: string, dto: ModifierFactureDto) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      await em.update(Facture, id, { notes: dto.notes });
      return this.trouver(id, em);
    });
  }

  async ajouterLigne(id: string, dto: LigneFactureDto) {
    return this.dataSource.transaction(async (em) => {
      const f = await this.charger(em, id, true);
      await this.insererLigne(em, f, dto);
      await this.recalculer(em, id);
      return this.trouver(id, em);
    });
  }

  async modifierLigne(id: string, ligneId: string, dto: LigneFactureDto) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      const l = await em.findOne(LigneFacture, { where: { id: ligneId, factureId: id } });
      if (!l) throw new NotFoundException('Ligne introuvable');
      if (l.ligneBlId && Number(dto.quantite) !== Number(l.quantite)) {
        throw new BadRequestException('Quantité livrée (ligne de BL) : seul le prix ou la remise peut changer');
      }
      const pu = dto.prixUnitaire ?? Number(l.prixUnitaire);
      const remise = dto.remisePct ?? Number(l.remisePct);
      await em.update(LigneFacture, ligneId, {
        quantite: dto.quantite, prixUnitaire: pu, remisePct: remise,
        ...(dto.tauxTva !== undefined ? { tauxTva: dto.tauxTva } : {}),
        ...(dto.designation ? { designation: dto.designation } : {}),
        montantHt: montantLigneHt(dto.quantite, pu, remise),
      });
      await this.recalculer(em, id);
      return this.trouver(id, em);
    });
  }

  async supprimerLigne(id: string, ligneId: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      const r = await em.delete(LigneFacture, { id: ligneId, factureId: id });
      if (!r.affected) throw new NotFoundException('Ligne introuvable');
      await this.recalculer(em, id);
      return this.trouver(id, em);
    });
  }

  /** Supprime une facture brouillon (les lignes de BL redeviennent à facturer) */
  async supprimer(id: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id, true);
      await em.delete(Facture, id);
      return { ok: true };
    });
  }

  /**
   * Émission : numéro définitif continu (FA-/AV-année-n°), date, échéance selon le délai
   * de paiement du client. La facture n'est plus modifiable ensuite (correction = avoir).
   */
  async emettre(id: string, dto: EmettreFactureDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const f = await this.charger(em, id, true);
      const lignes = await em.count(LigneFacture, { where: { factureId: id } });
      if (!lignes) throw new BadRequestException('La facture ne contient aucune ligne');
      if (Number(f.montantTtc) <= 0) throw new BadRequestException('Montant nul : émission impossible');

      const date = dto.dateFacture ?? aujourdhui();
      // Chronologie : pas de date antérieure à la dernière pièce émise de même type
      const [{ derniere }] = await em.query(
        `SELECT MAX(date_facture)::text AS derniere FROM factures WHERE type = $1 AND reference IS NOT NULL`, [f.type]);
      if (derniere && date < derniere) {
        throw new BadRequestException(`Date antérieure à la dernière ${f.type === 'AVOIR' ? 'pièce' : 'facture'} émise (${derniere})`);
      }
      if (date > ajouterJours(aujourdhui(), 0)) throw new BadRequestException('La date de facture ne peut pas être dans le futur');

      if (f.type === 'AVOIR' && f.factureOrigineId) {
        const [o] = await em.query(`
          SELECT o.montant_ttc, COALESCE((SELECT SUM(a.montant_ttc) FROM factures a
            WHERE a.facture_origine_id = o.id AND a.reference IS NOT NULL AND a.statut <> 'ANNULEE'), 0) AS deja
          FROM factures o WHERE o.id = $1
        `, [f.factureOrigineId]);
        if (Number(o.deja) + Number(f.montantTtc) > Number(o.montant_ttc) + 0.005) {
          throw new BadRequestException('Le total des avoirs dépasse le montant de la facture d\'origine');
        }
      }

      const [client] = await em.query('SELECT delai_paiement FROM clients WHERE id = $1', [f.clientId]);
      const reference = await this.commun.prochainNumero(em, f.type === 'AVOIR' ? 'AV' : 'FA', date);
      await em.update(Facture, id, {
        reference, statut: 'EMISE', dateFacture: date,
        dateEcheance: f.type === 'FACTURE' ? ajouterJours(date, Number(client?.delai_paiement ?? 30)) : date,
        emisePar: userId, emiseLe: new Date(),
      });

      // Avoir : imputé sur le reste dû de la facture d'origine (le surplus reste à rembourser)
      if (f.type === 'AVOIR' && f.factureOrigineId) {
        const origine = await em.findOne(Facture, { where: { id: f.factureOrigineId } });
        const imputable = origine && ['EMISE', 'PARTIELLEMENT_PAYEE'].includes(origine.statut) ? await this.resteDu(em, origine) : 0;
        const impute = arrondi2(Math.min(Number(f.montantTtc), Math.max(0, imputable)));
        if (impute > 0) {
          await em.insert(Reglement, { factureId: origine!.id, montant: impute, mode: 'AVOIR', dateReglement: date, reference: reference, createdBy: userId });
          await em.insert(Reglement, { factureId: id, montant: impute, mode: 'AVOIR', dateReglement: date, reference: origine!.reference, createdBy: userId });
          await this.majReglement(em, origine!.id);
          await this.majReglement(em, id);
        }
      }
      if (f.commandeId) await this.majStatutCommande(em, f.commandeId);
      return this.trouver(id, em);
    });
  }

  /** Avoir brouillon sur une facture émise (total ou partiel, ligne par ligne) */
  async creerAvoir(id: string, dto: CreerAvoirDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const f = await this.charger(em, id);
      if (f.type !== 'FACTURE') throw new BadRequestException('Un avoir ne peut porter que sur une facture');
      if (!['EMISE', 'PARTIELLEMENT_PAYEE', 'PAYEE'].includes(f.statut)) throw new BadRequestException('Facture non émise');
      const lignes = await em.find(LigneFacture, { where: { factureId: id }, order: { numLigne: 'ASC' } });

      // Quantités déjà reprises par des avoirs (émis ou brouillons)
      const deja: any[] = await em.query(`
        SELECT lf.designation, lf.prix_unitaire, SUM(lf.quantite) AS q FROM lignes_facture lf
        JOIN factures a ON a.id = lf.facture_id
        WHERE a.facture_origine_id = $1 AND a.statut <> 'ANNULEE'
        GROUP BY lf.designation, lf.prix_unitaire
      `, [id]);
      const cle = (d: string, p: number) => `${d}|${Number(p).toFixed(4)}`;
      const repris = new Map(deja.map((d) => [cle(d.designation, d.prix_unitaire), Number(d.q)]));

      const choix = dto.lignes?.length
        ? dto.lignes.map((x) => {
            const l = lignes.find((y) => y.id === x.ligneFactureId);
            if (!l) throw new BadRequestException('Ligne de facture introuvable');
            return { l, q: x.quantite };
          })
        : lignes.map((l) => ({ l, q: Number(l.quantite) - (repris.get(cle(l.designation, l.prixUnitaire)) ?? 0) })).filter((x) => x.q > 1e-9);
      if (!choix.length) throw new BadRequestException('Tout a déjà été repris par des avoirs');

      const avoir = await em.save(Facture, em.create(Facture, {
        type: 'AVOIR', statut: 'BROUILLON', clientId: f.clientId, commandeId: f.commandeId,
        factureOrigineId: f.id, notes: dto.motif ? `Avoir sur ${f.reference} — ${dto.motif}` : `Avoir sur ${f.reference}`,
        createdBy: userId,
      }));
      let n = 0;
      for (const { l, q } of choix) {
        const dispo = Number(l.quantite) - (repris.get(cle(l.designation, l.prixUnitaire)) ?? 0);
        if (q > dispo + 1e-9) throw new BadRequestException(`« ${l.designation} » : ${q} demandé, ${dispo} restant à reprendre`);
        n += 10;
        await em.insert(LigneFacture, {
          factureId: avoir.id, numLigne: n, articleId: l.articleId, designation: l.designation,
          quantite: q, prixUnitaire: l.prixUnitaire, remisePct: l.remisePct, tauxTva: l.tauxTva,
          montantHt: montantLigneHt(q, l.prixUnitaire, l.remisePct),
          ligneCommandeId: l.ligneCommandeId,
        });
      }
      await this.recalculer(em, avoir.id);
      return this.trouver(avoir.id, em);
    });
  }

  async ajouterReglement(id: string, dto: ReglementDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const f = await this.charger(em, id);
      if (!['EMISE', 'PARTIELLEMENT_PAYEE'].includes(f.statut)) {
        throw new BadRequestException(f.statut === 'PAYEE' ? 'Facture déjà soldée' : 'Facture non émise');
      }
      if (dto.mode === 'AVOIR') throw new BadRequestException('L\'imputation d\'un avoir est automatique à son émission');
      const reste = await this.resteDu(em, f);
      if (dto.montant > reste + 0.005) throw new BadRequestException(`Montant supérieur au reste à régler (${reste.toFixed(2)} €)`);
      await em.insert(Reglement, {
        factureId: id, montant: dto.montant, mode: dto.mode as any,
        dateReglement: dto.dateReglement ?? aujourdhui(), reference: dto.reference ?? null, createdBy: userId,
      });
      await this.majReglement(em, id);
      return this.trouver(id, em);
    });
  }

  async supprimerReglement(id: string, reglementId: string) {
    return this.dataSource.transaction(async (em) => {
      await this.charger(em, id);
      const reg = await em.findOne(Reglement, { where: { id: reglementId, factureId: id } });
      if (!reg) throw new NotFoundException('Règlement introuvable');
      if (reg.mode === 'AVOIR') throw new BadRequestException('Imputation d\'avoir : elle ne peut pas être supprimée');
      await em.delete(Reglement, reglementId);
      await this.majReglement(em, id);
      return this.trouver(id, em);
    });
  }

  // ── Interne ────────────────────────────────────────────────────────────────
  private async charger(em: EntityManager, id: string, brouillon = false) {
    verifierId(id);
    const f = await em.findOne(Facture, { where: { id }, lock: { mode: 'pessimistic_write' } });
    if (!f) throw new NotFoundException('Facture introuvable');
    if (brouillon && f.statut !== 'BROUILLON') {
      throw new BadRequestException('Facture émise : elle n\'est plus modifiable (faire un avoir)');
    }
    return f;
  }

  private async insererLigne(em: EntityManager, f: Facture, dto: LigneFactureDto) {
    let designation = dto.designation;
    let pu = dto.prixUnitaire, remise = dto.remisePct, tva = dto.tauxTva;
    if (dto.articleId) {
      await this.commun.verifierVendable(dto.articleId, em);
      const p = await this.commun.prixPropose(dto.articleId, f.clientId, dto.quantite, em);
      designation ??= p.designation; pu ??= p.prixUnitaire; remise ??= p.remisePct; tva ??= p.tauxTva;
    } else {
      if (!designation) throw new BadRequestException('Désignation obligatoire pour une ligne sans article');
      if (pu === undefined) throw new BadRequestException('Prix obligatoire pour une ligne sans article');
      const [c] = await em.query('SELECT exonere_tva FROM clients WHERE id = $1', [f.clientId]);
      tva ??= c?.exonere_tva ? 0 : 20;
    }
    const [{ max }] = await em.query('SELECT COALESCE(MAX(num_ligne), 0) AS max FROM lignes_facture WHERE facture_id = $1', [f.id]);
    await em.insert(LigneFacture, {
      factureId: f.id, numLigne: Number(max) + 10, articleId: dto.articleId ?? null, designation: designation!,
      quantite: dto.quantite, prixUnitaire: pu!, remisePct: remise ?? 0, tauxTva: tva ?? 20,
      montantHt: montantLigneHt(dto.quantite, pu!, remise ?? 0),
    });
  }

  private async recalculer(em: EntityManager, id: string) {
    const lignes = await em.find(LigneFacture, { where: { factureId: id } });
    const t = totauxDocument(lignes.map((l) => ({ quantite: Number(l.quantite), prixUnitaire: Number(l.prixUnitaire), remisePct: Number(l.remisePct), tauxTva: Number(l.tauxTva) })));
    await em.update(Facture, id, { montantHt: t.ht, montantTva: t.tva, montantTtc: t.ttc });
  }

  /** Reste dû = TTC − règlements (dont avoirs imputés, mode AVOIR) */
  private async resteDu(em: EntityManager, f: Facture) {
    const [r] = await em.query('SELECT COALESCE(SUM(montant), 0) AS regle FROM reglements WHERE facture_id = $1', [f.id]);
    return arrondi2(Number(f.montantTtc) - Number(r.regle));
  }

  /** montant_regle = somme des règlements ; statut payé / partiellement payé */
  private async majReglement(em: EntityManager, id: string) {
    const f = await em.findOne(Facture, { where: { id } });
    if (!f || !['EMISE', 'PARTIELLEMENT_PAYEE', 'PAYEE'].includes(f.statut)) return;
    const reste = await this.resteDu(em, f);
    const regle = arrondi2(Number(f.montantTtc) - reste);
    const statut = reste <= 0.005 ? 'PAYEE' : regle > 0 ? 'PARTIELLEMENT_PAYEE' : 'EMISE';
    await em.update(Facture, id, { montantRegle: regle, statut });
  }

  /** Commande entièrement facturée (les avoirs, gestes commerciaux ou retours, ne rouvrent pas la facturation) → FACTUREE */
  private async majStatutCommande(em: EntityManager, commandeId: string) {
    const [s] = await em.query(`
      SELECT bool_and(COALESCE(fq.q, 0) >= l.quantite_commandee - 1e-9) AS tout, c.statut
      FROM lignes_commande_client l
      JOIN commandes_clients c ON c.id = l.commande_id
      LEFT JOIN LATERAL (
        SELECT SUM(lf.quantite) AS q
        FROM lignes_facture lf JOIN factures f ON f.id = lf.facture_id
        WHERE lf.ligne_commande_id = l.id AND f.type = 'FACTURE' AND f.reference IS NOT NULL AND f.statut <> 'ANNULEE'
      ) fq ON true
      WHERE l.commande_id = $1
      GROUP BY c.statut
    `, [commandeId]);
    if (s?.tout && !['CLOSE', 'ANNULEE', 'FACTUREE'].includes(s.statut)) {
      await em.query(`UPDATE commandes_clients SET statut = 'FACTUREE' WHERE id = $1`, [commandeId]);
    }
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('ventes')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('factures')
export class FacturesController {
  constructor(private readonly service: FacturesService) {}

  @Get()
  @ApiQuery({ name: 'statut', required: false, description: 'BROUILLON, EMISE, PARTIELLEMENT_PAYEE, PAYEE ou A_REGLER' })
  @ApiQuery({ name: 'clientId', required: false }) @ApiQuery({ name: 'type', required: false })
  @ApiQuery({ name: 'enRetard', required: false, type: Boolean }) @ApiQuery({ name: 'recherche', required: false })
  lister(
    @Query('statut') statut?: string, @Query('clientId') clientId?: string, @Query('type') type?: string,
    @Query('enRetard') enRetard?: string, @Query('recherche') recherche?: string,
  ) {
    return this.service.lister({ statut, clientId, type, enRetard: enRetard === 'true', recherche });
  }

  @Get('a-facturer') @ApiQuery({ name: 'clientId', required: false })
  @ApiOperation({ summary: 'BL expédiés non facturés' })
  aFacturer(@Query('clientId') clientId?: string) { return this.service.aFacturer(clientId || undefined); }

  @Get(':id') trouver(@Param('id') id: string) { return this.service.trouver(id); }

  @Post() @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Facture libre (brouillon)' })
  creer(@Body() dto: CreerFactureDto, @CurrentUser() u: JwtUser) { return this.service.creer(dto, u.id); }

  @Post('depuis-bl') @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Facturer un ou plusieurs BL d\'un client' })
  depuisBl(@Body() dto: FactureDepuisBlDto, @CurrentUser() u: JwtUser) { return this.service.depuisBl(dto, u.id); }

  @Post('depuis-commande') @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Facturer le reste d\'une commande, ou un acompte en %' })
  depuisCommande(@Body() dto: FactureDepuisCommandeDto, @CurrentUser() u: JwtUser) { return this.service.depuisCommande(dto, u.id); }

  @Put(':id') @Roles(...ROLES_FACTURATION)
  modifier(@Param('id') id: string, @Body() dto: ModifierFactureDto) { return this.service.modifier(id, dto); }

  @Delete(':id') @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Supprimer une facture brouillon' })
  supprimer(@Param('id') id: string) { return this.service.supprimer(id); }

  @Post(':id/lignes') @Roles(...ROLES_FACTURATION)
  ajouterLigne(@Param('id') id: string, @Body() dto: LigneFactureDto) { return this.service.ajouterLigne(id, dto); }

  @Put(':id/lignes/:ligneId') @Roles(...ROLES_FACTURATION)
  modifierLigne(@Param('id') id: string, @Param('ligneId') ligneId: string, @Body() dto: LigneFactureDto) {
    return this.service.modifierLigne(id, ligneId, dto);
  }

  @Delete(':id/lignes/:ligneId') @Roles(...ROLES_FACTURATION)
  supprimerLigne(@Param('id') id: string, @Param('ligneId') ligneId: string) { return this.service.supprimerLigne(id, ligneId); }

  @Post(':id/emettre') @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Émettre : numéro définitif, plus modifiable' })
  emettre(@Param('id') id: string, @Body() dto: EmettreFactureDto, @CurrentUser() u: JwtUser) { return this.service.emettre(id, dto, u.id); }

  @Post(':id/avoir') @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Créer un avoir (total ou partiel) sur une facture émise' })
  creerAvoir(@Param('id') id: string, @Body() dto: CreerAvoirDto, @CurrentUser() u: JwtUser) { return this.service.creerAvoir(id, dto, u.id); }

  @Post(':id/reglements') @Roles(...ROLES_FACTURATION) @ApiOperation({ summary: 'Enregistrer un règlement' })
  ajouterReglement(@Param('id') id: string, @Body() dto: ReglementDto, @CurrentUser() u: JwtUser) {
    return this.service.ajouterReglement(id, dto, u.id);
  }

  @Delete(':id/reglements/:reglementId') @Roles(...ROLES_FACTURATION)
  supprimerReglement(@Param('id') id: string, @Param('reglementId') reglementId: string) {
    return this.service.supprimerReglement(id, reglementId);
  }
}
