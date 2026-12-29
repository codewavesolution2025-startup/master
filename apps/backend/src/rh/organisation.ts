import {
  Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards,
  Injectable, NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, PartialType } from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import {
  IsString, IsOptional, IsBoolean, IsIn, IsArray, IsInt, Min, Max, Matches, MaxLength, IsDateString,
} from 'class-validator';
import { JwtAuthGuard, RolesGuard } from '../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { IsUuid, UUID_PG_REGEX } from '../common/validators/is-uuid';

// ═══════════════════════════════════════════════════════════════════════════
// RH — organisation : qui fait quoi, où, sur quelle machine, dans quel magasin
//  - équipes (horaires)
//  - habilitations : qui est autorisé sur un poste, une machine, un magasin
//  - affectations : qui est affecté où, avec quel rôle, sur quelle période
//  - plan du jour (organisation), candidats, activité réelle (qui a fait quoi)
// ═══════════════════════════════════════════════════════════════════════════

export const NIVEAUX = ['APPRENTI', 'AUTONOME', 'EXPERT', 'FORMATEUR'] as const;
export const ROLES_AFFECTATION = [
  'OPERATEUR', 'REGLEUR', 'CHEF_EQUIPE', 'CONTROLEUR', 'MAGASINIER', 'CARISTE', 'MAINTENANCE', 'RESPONSABLE',
] as const;
const ROLES_ECRITURE = [UserRole.ADMIN, UserRole.DIRECTEUR, UserRole.RESP_PROD];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Date du jour au format AAAA-MM-JJ (heure locale du serveur) */
export function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function dateValide(d?: string): string {
  if (!d) return aujourdhui();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new BadRequestException('Date attendue au format AAAA-MM-JJ');
  return d;
}
function uuidOpt(v?: string, nom = 'identifiant'): string | null {
  if (!v) return null;
  if (!UUID_PG_REGEX.test(v)) throw new BadRequestException(`${nom} invalide`);
  return v;
}

type Cible = { posteChargeId?: string | null; machineId?: string | null; magasinId?: string | null; atelierId?: string | null };

/**
 * Habilitation d'un employé sur une ressource à une date.
 * Machine : habilitation sur la machine, sinon sur le poste de charge de la machine.
 * Atelier : aucune habilitation requise.
 */
export async function verifierHabilitation(
  db: DataSource | EntityManager, employeId: string, cible: Cible, date = aujourdhui(),
): Promise<{ requise: boolean; niveau: string | null; expiree: boolean; via: string | null; message: string | null }> {
  if (cible.atelierId && !cible.posteChargeId && !cible.machineId && !cible.magasinId) {
    return { requise: false, niveau: null, expiree: false, via: null, message: null };
  }
  const rows: any[] = await db.query(`
    SELECT h.niveau, (h.date_expiration IS NOT NULL AND h.date_expiration < $5::date) AS expiree,
           CASE WHEN h.machine_id IS NOT NULL THEN 'MACHINE' WHEN h.poste_charge_id IS NOT NULL THEN 'POSTE' ELSE 'MAGASIN' END AS via
    FROM habilitations h
    WHERE h.employe_id = $1
      AND h.date_obtention <= $5::date
      AND ( ($2::uuid IS NOT NULL AND h.machine_id = $2)
         OR ($3::uuid IS NOT NULL AND h.poste_charge_id = $3)
         OR ($2::uuid IS NOT NULL AND h.poste_charge_id = (SELECT poste_charge_id FROM machines WHERE id = $2))
         OR ($3::uuid IS NOT NULL AND h.machine_id IN (SELECT id FROM machines WHERE poste_charge_id = $3))
         OR ($4::uuid IS NOT NULL AND h.magasin_id = $4) )
    ORDER BY expiree, (h.machine_id IS NOT NULL) DESC
    LIMIT 1
  `, [employeId, cible.machineId ?? null, cible.posteChargeId ?? null, cible.magasinId ?? null, date]);
  const h = rows[0];
  if (!h) return { requise: true, niveau: null, expiree: false, via: null, message: 'Aucune habilitation sur cette ressource' };
  if (h.expiree) return { requise: true, niveau: h.niveau, expiree: true, via: h.via, message: 'Habilitation expirée' };
  return { requise: true, niveau: h.niveau, expiree: false, via: h.via, message: null };
}

/** Absence approuvée couvrant la date (null si présent) */
export async function absenceDuJour(db: DataSource | EntityManager, employeId: string, date = aujourdhui()): Promise<string | null> {
  const r: any[] = await db.query(`
    SELECT type_absence::text AS t FROM conges
    WHERE employe_id = $1 AND statut = 'APPROUVE' AND $2::date BETWEEN date_debut AND date_fin LIMIT 1
  `, [employeId, date]);
  return r[0]?.t ?? null;
}

/**
 * Contrôles avant de confier un travail à un employé sur une machine / un poste :
 * actif, habilitation valide, pas absent. Retourne son nom et la liste des problèmes.
 */
export async function problemesOperateur(
  db: DataSource | EntityManager, employeId: string, cible: Cible, date = aujourdhui(),
): Promise<{ nom: string; problemes: string[] }> {
  const [e] = await db.query(`SELECT prenom || ' ' || nom AS nom, statut::text AS statut FROM employes WHERE id = $1`, [employeId]);
  if (!e) throw new NotFoundException('Employé introuvable');
  if (e.statut !== 'ACTIF') throw new BadRequestException(`${e.nom} n'est pas actif (${e.statut})`);
  const problemes: string[] = [];
  const hab = await verifierHabilitation(db, employeId, cible, date);
  if (hab.requise && !hab.niveau) problemes.push('aucune habilitation sur cette machine / ce poste');
  else if (hab.expiree) problemes.push('habilitation expirée');
  const abs = await absenceDuJour(db, employeId, date);
  if (abs) problemes.push(`absent le ${date} (${abs})`);
  return { nom: e.nom, problemes };
}

/** Fiche employé liée au compte de connexion */
export async function employeDuCompte(db: DataSource | EntityManager, utilisateurId: string): Promise<any | null> {
  const r: any[] = await db.query(`
    SELECT id, matricule, nom, prenom, statut::text AS statut FROM employes WHERE utilisateur_id = $1
  `, [utilisateurId]);
  return r[0] ?? null;
}

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class EquipeDto {
  @IsString() @MaxLength(20) @Matches(/^[A-Z0-9_-]+$/, { message: 'Code : majuscules, chiffres, _ ou -' }) code: string;
  @IsString() @MaxLength(80) libelle: string;
  @IsOptional() @IsUuid() siteId?: string | null;
  @Matches(HHMM, { message: 'Heure de début HH:MM' }) heureDebut: string;
  @Matches(HHMM, { message: 'Heure de fin HH:MM' }) heureFin: string;
  @IsOptional() @IsArray() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) jours?: number[];
  @IsOptional() @Matches(/^#[0-9A-Fa-f]{6}$/) couleur?: string;
  @IsOptional() @IsBoolean() actif?: boolean;
}

export class HabilitationDto {
  @IsUuid() employeId: string;
  @IsOptional() @IsUuid() posteChargeId?: string;
  @IsOptional() @IsUuid() machineId?: string;
  @IsOptional() @IsUuid() magasinId?: string;
  @IsOptional() @IsIn(NIVEAUX as unknown as string[]) niveau?: string;
  @IsOptional() @IsDateString() dateObtention?: string;
  @IsOptional() @IsDateString() dateExpiration?: string | null;
  @IsOptional() @IsUuid() validePar?: string | null;
  @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

export class ModifierEquipeDto extends PartialType(EquipeDto) {}

export class ModifierHabilitationDto {
  @IsOptional() @IsIn(NIVEAUX as unknown as string[]) niveau?: string;
  @IsOptional() @IsDateString() dateObtention?: string;
  @IsOptional() @IsDateString() dateExpiration?: string | null;
  @IsOptional() @IsUuid() validePar?: string | null;
  @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

export class AffectationDto {
  @IsUuid() employeId: string;
  @IsOptional() @IsUuid() posteChargeId?: string;
  @IsOptional() @IsUuid() machineId?: string;
  @IsOptional() @IsUuid() magasinId?: string;
  @IsOptional() @IsUuid() atelierId?: string;
  @IsOptional() @IsIn(ROLES_AFFECTATION as unknown as string[]) role?: string;
  @IsOptional() @IsUuid() equipeId?: string | null;
  @IsOptional() @IsDateString() dateDebut?: string;
  @IsOptional() @IsDateString() dateFin?: string | null;
  @IsOptional() @IsBoolean() principale?: boolean;
  @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
  /** Affecter malgré l'absence d'habilitation / un congé */
  @IsOptional() @IsBoolean() forcer?: boolean;
}

export class ModifierAffectationDto {
  @IsOptional() @IsIn(ROLES_AFFECTATION as unknown as string[]) role?: string;
  @IsOptional() @IsUuid() equipeId?: string | null;
  @IsOptional() @IsDateString() dateDebut?: string;
  @IsOptional() @IsDateString() dateFin?: string | null;
  @IsOptional() @IsBoolean() principale?: boolean;
  @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

export class TerminerAffectationDto {
  @IsOptional() @IsDateString() dateFin?: string;
}

export class LienCompteDto {
  @IsOptional() @IsUuid() utilisateurId?: string | null;
}

export class OrganisationEmployeDto {
  @IsOptional() @IsUuid() equipeId?: string | null;
  @IsOptional() @IsUuid() atelierId?: string | null;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class OrganisationService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  // ── Référentiels (listes de choix) ──────────────────────────────────────
  async referentiels(siteId?: string) {
    const s = uuidOpt(siteId, 'Site');
    const [sites, ateliers, postes, machines, magasins, equipes, employes, utilisateurs] = await Promise.all([
      this.db.query(`SELECT id, code, nom FROM sites ORDER BY code`),
      this.db.query(`SELECT id, code, nom, site_id AS "siteId" FROM ateliers WHERE actif AND ($1::uuid IS NULL OR site_id = $1) ORDER BY code`, [s]),
      this.db.query(`SELECT id, code, libelle, site_id AS "siteId", atelier_id AS "atelierId" FROM postes_charge WHERE actif AND ($1::uuid IS NULL OR site_id = $1) ORDER BY code`, [s]),
      this.db.query(`
        SELECT m.id, m.code, m.nom, m.poste_charge_id AS "posteChargeId", p.code AS "posteCode", p.site_id AS "siteId"
        FROM machines m LEFT JOIN postes_charge p ON p.id = m.poste_charge_id
        WHERE m.actif AND ($1::uuid IS NULL OR p.site_id = $1) ORDER BY m.code`, [s]),
      this.db.query(`SELECT id, code, nom, type, site_id AS "siteId" FROM magasins WHERE actif AND ($1::uuid IS NULL OR site_id = $1) ORDER BY code`, [s]),
      this.listerEquipes(),
      this.db.query(`
        SELECT id, matricule, nom, prenom, poste, service, site_id AS "siteId", equipe_id AS "equipeId", utilisateur_id AS "utilisateurId"
        FROM employes WHERE statut = 'ACTIF' AND ($1::uuid IS NULL OR site_id = $1 OR site_id IS NULL) ORDER BY nom, prenom`, [s]),
      this.db.query(`
        SELECT u.id, u.email, u.nom, u.prenom, u.role, e.id AS "employeId"
        FROM utilisateurs u LEFT JOIN employes e ON e.utilisateur_id = u.id WHERE u.actif ORDER BY u.nom`),
    ]);
    return {
      sites, ateliers, postes, machines, magasins, equipes, employes, utilisateurs,
      niveaux: NIVEAUX, roles: ROLES_AFFECTATION,
    };
  }

  // ── Équipes ─────────────────────────────────────────────────────────────
  listerEquipes() {
    return this.db.query(`
      SELECT q.id, q.code, q.libelle, q.site_id AS "siteId", s.code AS "siteCode",
             to_char(q.heure_debut, 'HH24:MI') AS "heureDebut", to_char(q.heure_fin, 'HH24:MI') AS "heureFin",
             q.jours, q.couleur, q.actif,
             (SELECT COUNT(*)::int FROM employes e WHERE e.equipe_id = q.id AND e.statut = 'ACTIF') AS "nbEmployes"
      FROM equipes q LEFT JOIN sites s ON s.id = q.site_id
      ORDER BY q.heure_debut, q.code`);
  }

  async creerEquipe(dto: EquipeDto) {
    const r = await this.db.query(`
      INSERT INTO equipes (code, libelle, site_id, heure_debut, heure_fin, jours, couleur, actif)
      VALUES ($1,$2,$3,$4,$5,COALESCE($6::smallint[], '{1,2,3,4,5}'),COALESCE($7,'#4FC3F7'),COALESCE($8,true))
      RETURNING id`,
      [dto.code, dto.libelle, dto.siteId ?? null, dto.heureDebut, dto.heureFin, dto.jours ?? null, dto.couleur ?? null, dto.actif ?? null],
    ).catch((e) => this.erreurUnique(e, 'Ce code d\'équipe existe déjà'));
    return (await this.listerEquipes()).find((q: any) => q.id === r[0].id);
  }

  async modifierEquipe(id: string, dto: ModifierEquipeDto) {
    await this.db.query(`
      UPDATE equipes SET
        code = COALESCE($2, code), libelle = COALESCE($3, libelle),
        site_id = CASE WHEN $10 THEN $4::uuid ELSE site_id END,
        heure_debut = COALESCE($5::time, heure_debut), heure_fin = COALESCE($6::time, heure_fin),
        jours = COALESCE($7::smallint[], jours), couleur = COALESCE($8, couleur), actif = COALESCE($9, actif)
      WHERE id = $1 RETURNING id`,
      [id, dto.code ?? null, dto.libelle ?? null, dto.siteId ?? null, dto.heureDebut ?? null, dto.heureFin ?? null,
       dto.jours ?? null, dto.couleur ?? null, dto.actif ?? null, dto.siteId !== undefined],
    ).catch((e) => this.erreurUnique(e, 'Ce code d\'équipe existe déjà'));
    const eq = (await this.listerEquipes()).find((q: any) => q.id === id);
    if (!eq) throw new NotFoundException('Équipe introuvable');
    return eq;
  }

  async supprimerEquipe(id: string) {
    const [u] = await this.db.query(`
      SELECT (SELECT COUNT(*) FROM employes WHERE equipe_id = $1)::int
           + (SELECT COUNT(*) FROM affectations WHERE equipe_id = $1 AND (date_fin IS NULL OR date_fin >= CURRENT_DATE))::int AS n`, [id]);
    if (u.n > 0) throw new ConflictException(`Équipe utilisée (${u.n} employé(s) ou affectation(s)) : désactivez-la plutôt`);
    await this.db.query(`DELETE FROM equipes WHERE id = $1`, [id]);
    return { supprime: true };
  }

  // ── Habilitations ───────────────────────────────────────────────────────
  async listerHabilitations(q: { employeId?: string; posteChargeId?: string; machineId?: string; magasinId?: string; siteId?: string }) {
    const p = [uuidOpt(q.employeId), uuidOpt(q.posteChargeId), uuidOpt(q.machineId), uuidOpt(q.magasinId), uuidOpt(q.siteId), aujourdhui()];
    return this.db.query(`
      SELECT h.id, h.employe_id AS "employeId", e.matricule, e.nom, e.prenom,
             h.poste_charge_id AS "posteChargeId", h.machine_id AS "machineId", h.magasin_id AS "magasinId",
             CASE WHEN h.machine_id IS NOT NULL THEN 'MACHINE' WHEN h.poste_charge_id IS NOT NULL THEN 'POSTE' ELSE 'MAGASIN' END AS "type",
             COALESCE(m.code, pc.code, mg.code) AS "ressourceCode",
             COALESCE(m.nom, pc.libelle, mg.nom) AS "ressourceLibelle",
             h.niveau, h.date_obtention::text AS "dateObtention", h.date_expiration::text AS "dateExpiration",
             (h.date_expiration IS NOT NULL AND h.date_expiration < $6::date) AS expiree,
             (h.date_expiration IS NOT NULL AND h.date_expiration >= $6::date AND h.date_expiration < $6::date + 30) AS "expireBientot",
             h.valide_par AS "validePar", v.prenom || ' ' || v.nom AS "valideParNom", h.commentaire
      FROM habilitations h
      JOIN employes e ON e.id = h.employe_id
      LEFT JOIN postes_charge pc ON pc.id = h.poste_charge_id
      LEFT JOIN machines m ON m.id = h.machine_id
      LEFT JOIN postes_charge pm ON pm.id = m.poste_charge_id
      LEFT JOIN magasins mg ON mg.id = h.magasin_id
      LEFT JOIN employes v ON v.id = h.valide_par
      WHERE ($1::uuid IS NULL OR h.employe_id = $1)
        AND ($2::uuid IS NULL OR h.poste_charge_id = $2)
        AND ($3::uuid IS NULL OR h.machine_id = $3)
        AND ($4::uuid IS NULL OR h.magasin_id = $4)
        AND ($5::uuid IS NULL OR COALESCE(pc.site_id, pm.site_id, mg.site_id) = $5)
      ORDER BY e.nom, e.prenom, "type", "ressourceCode"`, p);
  }

  /** Matrice employés × ressources (postes, machines, magasins) */
  async matrice(siteId?: string) {
    const s = uuidOpt(siteId, 'Site');
    const [ref, habs] = await Promise.all([this.referentiels(s ?? undefined), this.listerHabilitations({ siteId: s ?? undefined })]);
    const ressources = [
      ...ref.postes.map((p: any) => ({ type: 'POSTE', id: p.id, code: p.code, libelle: p.libelle })),
      ...ref.machines.map((m: any) => ({ type: 'MACHINE', id: m.id, code: m.code, libelle: m.nom, parent: m.posteCode })),
      ...ref.magasins.map((m: any) => ({ type: 'MAGASIN', id: m.id, code: m.code, libelle: m.nom })),
    ];
    const cellules: Record<string, Record<string, any>> = {};
    for (const h of habs) {
      const cle = h.machineId || h.posteChargeId || h.magasinId;
      (cellules[h.employeId] ??= {})[cle] = {
        id: h.id, niveau: h.niveau, expiree: h.expiree, expireBientot: h.expireBientot, dateExpiration: h.dateExpiration,
      };
    }
    // Couverture : personnes habilitées (non expirées) par ressource.
    // Poste ↔ machines : une habilitation poste vaut pour ses machines ; une habilitation machine compte pour son poste.
    const posteDeMachine = new Map<string, string>(ref.machines.map((m: any) => [m.id, m.posteChargeId]));
    const personnes: Record<string, Set<string>> = {};
    const ajouter = (cle: string | null | undefined, emp: string) => { if (cle) (personnes[cle] ??= new Set()).add(emp); };
    for (const h of habs) if (!h.expiree) {
      if (h.machineId) { ajouter(h.machineId, h.employeId); ajouter(posteDeMachine.get(h.machineId), h.employeId); }
      else if (h.posteChargeId) {
        ajouter(h.posteChargeId, h.employeId);
        for (const [mId, pId] of posteDeMachine) if (pId === h.posteChargeId) ajouter(mId, h.employeId);
      } else ajouter(h.magasinId, h.employeId);
    }
    const couverture: Record<string, number> = Object.fromEntries(Object.entries(personnes).map(([k, v]) => [k, v.size]));
    return { employes: ref.employes, ressources, cellules, couverture, niveaux: NIVEAUX };
  }

  async creerHabilitation(dto: HabilitationDto) {
    this.uneCible(dto, false);
    await this.employeActif(dto.employeId);
    const r = await this.db.query(`
      INSERT INTO habilitations (employe_id, poste_charge_id, machine_id, magasin_id, niveau, date_obtention, date_expiration, valide_par, commentaire)
      VALUES ($1,$2,$3,$4,COALESCE($5,'AUTONOME'),COALESCE($6::date, CURRENT_DATE),$7,$8,$9) RETURNING id`,
      [dto.employeId, dto.posteChargeId ?? null, dto.machineId ?? null, dto.magasinId ?? null, dto.niveau ?? null,
       dto.dateObtention ?? null, dto.dateExpiration ?? null, dto.validePar ?? null, dto.commentaire ?? null],
    ).catch((e) => this.erreurUnique(e, 'Cet employé est déjà habilité sur cette ressource : modifiez l\'habilitation existante'));
    return this.uneHabilitation(r[0].id);
  }

  async modifierHabilitation(id: string, dto: ModifierHabilitationDto) {
    await this.db.query(`
      UPDATE habilitations SET
        niveau = COALESCE($2, niveau),
        date_obtention = COALESCE($3::date, date_obtention),
        date_expiration = CASE WHEN $7 THEN $4::date ELSE date_expiration END,
        valide_par = CASE WHEN $8 THEN $5::uuid ELSE valide_par END,
        commentaire = COALESCE($6, commentaire)
      WHERE id = $1 RETURNING id`,
      [id, dto.niveau ?? null, dto.dateObtention ?? null, dto.dateExpiration ?? null, dto.validePar ?? null,
       dto.commentaire ?? null, dto.dateExpiration !== undefined, dto.validePar !== undefined],
    ).catch((e) => { if (e.code === '23514') throw new BadRequestException('La date d\'expiration doit suivre la date d\'obtention'); throw e; });
    return this.uneHabilitation(id);
  }

  async supprimerHabilitation(id: string) {
    await this.uneHabilitation(id);
    await this.db.query(`DELETE FROM habilitations WHERE id = $1`, [id]);
    return { supprime: true };
  }

  private async uneHabilitation(id: string) {
    const r = await this.db.query(`SELECT employe_id FROM habilitations WHERE id = $1`, [id]);
    if (!r.length) throw new NotFoundException('Habilitation introuvable');
    return (await this.listerHabilitations({ employeId: r[0].employe_id })).find((h: any) => h.id === id);
  }

  // ── Affectations ────────────────────────────────────────────────────────
  async listerAffectations(q: { date?: string; employeId?: string; toutes?: string; siteId?: string }) {
    const date = q.toutes === 'true' ? null : dateValide(q.date);
    return this.db.query(`
      SELECT a.id, a.employe_id AS "employeId", e.matricule, e.nom, e.prenom, e.poste AS "fonction",
             a.poste_charge_id AS "posteChargeId", a.machine_id AS "machineId", a.magasin_id AS "magasinId", a.atelier_id AS "atelierId",
             CASE WHEN a.machine_id IS NOT NULL THEN 'MACHINE' WHEN a.poste_charge_id IS NOT NULL THEN 'POSTE'
                  WHEN a.magasin_id IS NOT NULL THEN 'MAGASIN' ELSE 'ATELIER' END AS "type",
             COALESCE(m.code, pc.code, mg.code, at.code) AS "ressourceCode",
             COALESCE(m.nom, pc.libelle, mg.nom, at.nom) AS "ressourceLibelle",
             a.role, a.equipe_id AS "equipeId", q.code AS "equipeCode", q.libelle AS "equipeLibelle", q.couleur AS "equipeCouleur",
             a.date_debut::text AS "dateDebut", a.date_fin::text AS "dateFin", a.principale, a.commentaire,
             (a.date_debut <= CURRENT_DATE AND (a.date_fin IS NULL OR a.date_fin >= CURRENT_DATE)) AS "enCours"
      FROM affectations a
      JOIN employes e ON e.id = a.employe_id
      LEFT JOIN postes_charge pc ON pc.id = a.poste_charge_id
      LEFT JOIN machines m ON m.id = a.machine_id
      LEFT JOIN postes_charge pm ON pm.id = m.poste_charge_id
      LEFT JOIN magasins mg ON mg.id = a.magasin_id
      LEFT JOIN ateliers at ON at.id = a.atelier_id
      LEFT JOIN equipes q ON q.id = COALESCE(a.equipe_id, e.equipe_id)
      WHERE ($1::date IS NULL OR (a.date_debut <= $1::date AND (a.date_fin IS NULL OR a.date_fin >= $1::date)))
        AND ($2::uuid IS NULL OR a.employe_id = $2)
        AND ($3::uuid IS NULL OR COALESCE(pc.site_id, pm.site_id, mg.site_id, at.site_id) = $3)
      ORDER BY e.nom, e.prenom, a.date_debut DESC`,
      [date, uuidOpt(q.employeId), uuidOpt(q.siteId)]);
  }

  async creerAffectation(dto: AffectationDto, userId: string) {
    this.uneCible(dto, true);
    const emp = await this.employeActif(dto.employeId);
    const debut = dto.dateDebut ?? aujourdhui();
    if (dto.dateFin && dto.dateFin < debut) throw new BadRequestException('La date de fin doit suivre la date de début');

    const avertissements = await this.controlesAffectation(dto.employeId, dto, debut, dto.dateFin ?? null, null);
    const chevauchement = avertissements.bloquants.find((m) => m.startsWith('Déjà affecté'));
    if (chevauchement) throw new ConflictException(`${emp.prenom} ${emp.nom} : ${chevauchement}`);
    if (avertissements.bloquants.length && !dto.forcer) {
      throw new ConflictException({
        message: `${emp.prenom} ${emp.nom} : ${avertissements.bloquants.join(' ; ')}`,
        avertissements: avertissements.bloquants, confirmable: true,
      });
    }

    const id = await this.db.transaction(async (em) => {
      if (dto.principale) {
        await em.query(`UPDATE affectations SET principale = false WHERE employe_id = $1 AND (date_fin IS NULL OR date_fin >= $2::date)`, [dto.employeId, debut]);
      }
      const r = await em.query(`
        INSERT INTO affectations (employe_id, poste_charge_id, machine_id, magasin_id, atelier_id, role, equipe_id,
                                  date_debut, date_fin, principale, commentaire, created_by)
        VALUES ($1,$2,$3,$4,$5,COALESCE($6,'OPERATEUR'),$7,$8::date,$9,COALESCE($10,false),$11,$12) RETURNING id`,
        [dto.employeId, dto.posteChargeId ?? null, dto.machineId ?? null, dto.magasinId ?? null, dto.atelierId ?? null,
         dto.role ?? null, dto.equipeId ?? null, debut, dto.dateFin ?? null, dto.principale ?? null, dto.commentaire ?? null, userId]);
      return r[0].id;
    });
    const a = (await this.listerAffectations({ toutes: 'true', employeId: dto.employeId })).find((x: any) => x.id === id);
    return { ...a, avertissements: [...avertissements.bloquants, ...avertissements.infos] };
  }

  async modifierAffectation(id: string, dto: ModifierAffectationDto) {
    const a = await this.uneAffectation(id);
    const debut = dto.dateDebut ?? a.date_debut;
    const fin = dto.dateFin !== undefined ? dto.dateFin : a.date_fin;
    if (fin && fin < debut) throw new BadRequestException('La date de fin doit suivre la date de début');
    const ctrl = await this.controlesAffectation(a.employe_id, {
      posteChargeId: a.poste_charge_id, machineId: a.machine_id, magasinId: a.magasin_id, atelierId: a.atelier_id,
    }, debut, fin, id);
    const chevauchement = ctrl.bloquants.find((m) => m.startsWith('Déjà affecté'));
    if (chevauchement) throw new ConflictException(chevauchement);

    await this.db.transaction(async (em) => {
      if (dto.principale) {
        await em.query(`UPDATE affectations SET principale = false WHERE employe_id = $1 AND id <> $2`, [a.employe_id, id]);
      }
      await em.query(`
        UPDATE affectations SET
          role = COALESCE($2, role),
          equipe_id = CASE WHEN $8 THEN $3::uuid ELSE equipe_id END,
          date_debut = $4::date, date_fin = $5::date,
          principale = COALESCE($6, principale),
          commentaire = COALESCE($7, commentaire)
        WHERE id = $1`,
        [id, dto.role ?? null, dto.equipeId ?? null, debut, fin ?? null, dto.principale ?? null, dto.commentaire ?? null, dto.equipeId !== undefined]);
    });
    return (await this.listerAffectations({ toutes: 'true', employeId: a.employe_id })).find((x: any) => x.id === id);
  }

  async terminerAffectation(id: string, dto: TerminerAffectationDto) {
    const a = await this.uneAffectation(id);
    const fin = dto.dateFin ?? aujourdhui();
    if (fin < a.date_debut) throw new BadRequestException('La date de fin doit suivre la date de début');
    await this.db.query(`UPDATE affectations SET date_fin = $2::date WHERE id = $1`, [id, fin]);
    return (await this.listerAffectations({ toutes: 'true', employeId: a.employe_id })).find((x: any) => x.id === id);
  }

  async supprimerAffectation(id: string) {
    await this.uneAffectation(id);
    await this.db.query(`DELETE FROM affectations WHERE id = $1`, [id]);
    return { supprime: true };
  }

  private async uneAffectation(id: string) {
    const r = await this.db.query(`
      SELECT id, employe_id, poste_charge_id, machine_id, magasin_id, atelier_id, date_debut::text, date_fin::text
      FROM affectations WHERE id = $1`, [id]);
    if (!r.length) throw new NotFoundException('Affectation introuvable');
    return r[0];
  }

  /** Contrôles : chevauchement, habilitation, absence au premier jour */
  private async controlesAffectation(employeId: string, cible: Cible, debut: string, fin: string | null, exclureId: string | null) {
    const bloquants: string[] = [];
    const infos: string[] = [];
    const [chev] = await this.db.query(`
      SELECT COUNT(*)::int AS n FROM affectations
      WHERE employe_id = $1 AND ($7::uuid IS NULL OR id <> $7)
        AND COALESCE(poste_charge_id::text,'') = COALESCE($2::text,'') AND COALESCE(machine_id::text,'') = COALESCE($3::text,'')
        AND COALESCE(magasin_id::text,'') = COALESCE($4::text,'') AND COALESCE(atelier_id::text,'') = COALESCE($5::text,'')
        AND daterange(date_debut, date_fin, '[]') && daterange($6::date, $8::date, '[]')`,
      [employeId, cible.posteChargeId ?? null, cible.machineId ?? null, cible.magasinId ?? null, cible.atelierId ?? null, debut, exclureId, fin]);
    if (chev.n > 0) bloquants.push('Déjà affecté à cette ressource sur la période');

    const hab = await verifierHabilitation(this.db, employeId, cible, debut);
    if (hab.requise && (!hab.niveau || hab.expiree)) bloquants.push(hab.message!);
    else if (hab.niveau === 'APPRENTI') infos.push('Niveau apprenti : à encadrer par une personne autonome');

    const abs = await absenceDuJour(this.db, employeId, debut);
    if (abs) bloquants.push(`Absent le ${debut} (${abs})`);

    const [autres] = await this.db.query(`
      SELECT COUNT(*)::int AS n FROM affectations
      WHERE employe_id = $1 AND ($3::uuid IS NULL OR id <> $3)
        AND date_debut <= $2::date AND (date_fin IS NULL OR date_fin >= $2::date)`, [employeId, debut, exclureId]);
    if (autres.n > 0) infos.push(`Déjà ${autres.n} autre(s) affectation(s) en cours (polyvalence)`);
    return { bloquants, infos };
  }

  // ── Plan d'organisation d'une journée ───────────────────────────────────
  async organisation(q: { date?: string; siteId?: string; equipeId?: string }) {
    const date = dateValide(q.date);
    const siteId = uuidOpt(q.siteId, 'Site');
    const equipeId = uuidOpt(q.equipeId, 'Équipe');
    const estAujourdhui = date === aujourdhui();
    const isoDow = ((new Date(`${date}T12:00:00`).getDay() + 6) % 7) + 1;

    const [sites, ateliers, postes, machines, magasins, affectations, habilitations, absences, presences, enCours, employes, equipes] = await Promise.all([
      this.db.query(`SELECT id, code, nom FROM sites WHERE ($1::uuid IS NULL OR id = $1) ORDER BY code`, [siteId]),
      this.db.query(`
        SELECT a.id, a.code, a.nom, a.type, a.site_id AS "siteId", u.prenom || ' ' || u.nom AS responsable
        FROM ateliers a LEFT JOIN utilisateurs u ON u.id = a.responsable_id
        WHERE a.actif AND ($1::uuid IS NULL OR a.site_id = $1) ORDER BY a.code`, [siteId]),
      this.db.query(`
        SELECT id, code, libelle, type, site_id AS "siteId", atelier_id AS "atelierId", etat
        FROM postes_charge WHERE actif AND ($1::uuid IS NULL OR site_id = $1) ORDER BY code`, [siteId]),
      this.db.query(`
        SELECT m.id, m.code, m.nom, m.etat, m.poste_charge_id AS "posteChargeId", (cm.derniere_communication > now()::timestamp - interval '2 minutes') AS "enLigne", cm.etat_courant AS "etatTempsReel"
        FROM machines m JOIN postes_charge p ON p.id = m.poste_charge_id
        LEFT JOIN connexions_machine cm ON cm.machine_id = m.id
        WHERE m.actif AND ($1::uuid IS NULL OR p.site_id = $1) ORDER BY m.code`, [siteId]).catch(() =>
        this.db.query(`
          SELECT m.id, m.code, m.nom, m.etat, m.poste_charge_id AS "posteChargeId"
          FROM machines m JOIN postes_charge p ON p.id = m.poste_charge_id
          WHERE m.actif AND ($1::uuid IS NULL OR p.site_id = $1) ORDER BY m.code`, [siteId])),
      this.db.query(`
        SELECT m.id, m.code, m.nom, m.type, m.site_id AS "siteId", m.atelier_id AS "atelierId", u.prenom || ' ' || u.nom AS responsable
        FROM magasins m LEFT JOIN utilisateurs u ON u.id = m.responsable_id
        WHERE m.actif AND ($1::uuid IS NULL OR m.site_id = $1) ORDER BY m.code`, [siteId]),
      this.db.query(`
        SELECT a.id, a.employe_id AS "employeId", e.matricule, e.nom, e.prenom, e.poste AS fonction,
               a.poste_charge_id AS "posteChargeId", a.machine_id AS "machineId", a.magasin_id AS "magasinId", a.atelier_id AS "atelierId",
               a.role, a.principale, COALESCE(a.equipe_id, e.equipe_id) AS "equipeId"
        FROM affectations a JOIN employes e ON e.id = a.employe_id
        WHERE e.statut = 'ACTIF' AND a.date_debut <= $1::date AND (a.date_fin IS NULL OR a.date_fin >= $1::date)
        ORDER BY a.role, e.nom`, [date]),
      this.db.query(`
        SELECT employe_id AS "employeId", poste_charge_id AS "posteChargeId", machine_id AS "machineId", magasin_id AS "magasinId", niveau,
               (date_expiration IS NOT NULL AND date_expiration < $1::date) AS expiree,
               (date_expiration IS NOT NULL AND date_expiration >= $1::date AND date_expiration < $1::date + 30) AS "expireBientot",
               date_expiration::text AS "dateExpiration"
        FROM habilitations WHERE date_obtention <= $1::date`, [date]),
      this.db.query(`
        SELECT employe_id AS "employeId", type_absence::text AS type FROM conges
        WHERE statut = 'APPROUVE' AND $1::date BETWEEN date_debut AND date_fin`, [date]),
      this.db.query(`
        SELECT employe_id AS "employeId", to_char(heure_entree,'HH24:MI') AS entree, to_char(heure_sortie,'HH24:MI') AS sortie, type_journee AS "typeJournee"
        FROM presences WHERE date_presence = $1::date`, [date]),
      estAujourdhui ? this.db.query(`
        SELECT op.id, op.poste_charge_id AS "posteChargeId", op.machine_id AS "machineId", op.operateur_id AS "operateurId",
               op.libelle, op.numero_op AS "numeroOp", o.reference AS "ofReference", ar.reference AS "articleReference",
               op.date_debut_reelle AS "depuis", e.prenom || ' ' || e.nom AS operateur
        FROM of_operations op JOIN ordres_fabrication o ON o.id = op.of_id
        LEFT JOIN articles ar ON ar.id = o.article_id
        LEFT JOIN employes e ON e.id = op.operateur_id
        WHERE op.statut = 'EN_COURS'`) : Promise.resolve([]),
      this.db.query(`
        SELECT e.id, e.matricule, e.nom, e.prenom, e.poste AS fonction, e.service, e.site_id AS "siteId", e.equipe_id AS "equipeId"
        FROM employes e WHERE e.statut = 'ACTIF' AND ($1::uuid IS NULL OR e.site_id = $1) ORDER BY e.nom, e.prenom`, [siteId]),
      this.listerEquipes(),
    ]);

    const eqParId = new Map<string, any>(equipes.map((e: any) => [e.id, e]));
    const absParEmp = new Map<string, string>(absences.map((a: any) => [a.employeId, a.type]));
    const presParEmp = new Map<string, any>(presences.map((p: any) => [p.employeId, p]));
    const machinesParId = new Map<string, any>(machines.map((m: any) => [m.id, m]));
    const alertes: { niveau: 'ERREUR' | 'ATTENTION' | 'INFO'; message: string; employeId?: string; ressource?: string }[] = [];

    const habilitation = (empId: string, c: Cible) => {
      if (c.atelierId) return { requise: false, niveau: null, expiree: false };
      const pour = habilitations.filter((h: any) => h.employeId === empId && (
        (c.machineId && h.machineId === c.machineId) ||
        (c.posteChargeId && h.posteChargeId === c.posteChargeId) ||
        (c.machineId && h.posteChargeId && h.posteChargeId === machinesParId.get(c.machineId)?.posteChargeId) ||
        (c.posteChargeId && h.machineId && machinesParId.get(h.machineId)?.posteChargeId === c.posteChargeId) ||
        (c.magasinId && h.magasinId === c.magasinId)));
      const valide = pour.find((h: any) => !h.expiree);
      if (valide) return { requise: true, niveau: valide.niveau, expiree: false, expireBientot: valide.expireBientot, dateExpiration: valide.dateExpiration };
      if (pour.length) return { requise: true, niveau: pour[0].niveau, expiree: true };
      return { requise: true, niveau: null, expiree: false };
    };

    const statutJour = (empId: string, eq: any) => {
      const abs = absParEmp.get(empId);
      if (abs) return { statut: 'ABSENT', detail: abs };
      const p = presParEmp.get(empId);
      if (p) return { statut: 'PRESENT', detail: p.entree ? `${p.entree}${p.sortie ? '–' + p.sortie : ''}` : p.typeJournee };
      if (eq && Array.isArray(eq.jours) && !eq.jours.map(Number).includes(isoDow)) return { statut: 'REPOS', detail: 'Hors jours de l\'équipe' };
      return { statut: 'PREVU', detail: null };
    };

    const affDe = (filtre: (a: any) => boolean, libelleRessource: string): any[] => affectations
      .filter(filtre)
      .filter((a: any) => !equipeId || a.equipeId === equipeId)
      .map((a: any) => {
        const eq = a.equipeId ? eqParId.get(a.equipeId) : null;
        const hab = habilitation(a.employeId, a);
        const jour = statutJour(a.employeId, eq);
        if (hab.requise && !hab.niveau) alertes.push({ niveau: 'ERREUR', message: `${a.prenom} ${a.nom} affecté(e) à ${libelleRessource} sans habilitation`, employeId: a.employeId, ressource: libelleRessource });
        else if (hab.expiree) alertes.push({ niveau: 'ERREUR', message: `${a.prenom} ${a.nom} : habilitation expirée sur ${libelleRessource}`, employeId: a.employeId, ressource: libelleRessource });
        else if ((hab as any).expireBientot) alertes.push({ niveau: 'ATTENTION', message: `${a.prenom} ${a.nom} : habilitation sur ${libelleRessource} expire le ${(hab as any).dateExpiration}`, employeId: a.employeId, ressource: libelleRessource });
        if (jour.statut === 'ABSENT') alertes.push({ niveau: 'ATTENTION', message: `${a.prenom} ${a.nom} affecté(e) à ${libelleRessource} mais absent(e) (${jour.detail})`, employeId: a.employeId, ressource: libelleRessource });
        return {
          affectationId: a.id, employeId: a.employeId, matricule: a.matricule, nom: a.nom, prenom: a.prenom, fonction: a.fonction,
          role: a.role, principale: a.principale,
          equipe: eq ? { id: eq.id, code: eq.code, libelle: eq.libelle, couleur: eq.couleur, horaire: `${eq.heureDebut}–${eq.heureFin}` } : null,
          habilitation: hab, jour,
        };
      });

    const opsDe = (filtre: (o: any) => boolean, libelleRessource: string): any[] => enCours.filter(filtre).map((o: any) => {
      if (!o.operateurId) alertes.push({ niveau: 'INFO', message: `${o.ofReference} op. ${o.numeroOp} en cours sur ${libelleRessource} sans opérateur déclaré`, ressource: libelleRessource });
      else {
        const hab = habilitation(o.operateurId, { machineId: o.machineId, posteChargeId: o.machineId ? null : o.posteChargeId });
        if (!hab.niveau || hab.expiree) alertes.push({ niveau: 'ERREUR', message: `${o.operateur} travaille sur ${libelleRessource} (${o.ofReference}) sans habilitation valide`, employeId: o.operateurId, ressource: libelleRessource });
      }
      return o;
    });

    const affectesIds = new Set<string>();
    const construirePoste = (p: any) => {
      const lib = `${p.code}`;
      const personnes = affDe((a) => a.posteChargeId === p.id, lib);
      personnes.forEach((x) => affectesIds.add(x.employeId));
      const mach = machines.filter((m: any) => m.posteChargeId === p.id).map((m: any) => {
        const pm = affDe((a) => a.machineId === m.id, m.code);
        pm.forEach((x) => affectesIds.add(x.employeId));
        const ops = opsDe((o) => o.machineId === m.id, m.code);
        const presents = pm.filter((x) => x.jour.statut !== 'ABSENT' && x.jour.statut !== 'REPOS').length + personnes.filter((x) => x.jour.statut !== 'ABSENT' && x.jour.statut !== 'REPOS').length;
        if (ops.length && presents === 0 && !ops.some((o: any) => o.operateurId)) {
          alertes.push({ niveau: 'ATTENTION', message: `${m.code} en production sans personne affectée présente`, ressource: m.code });
        }
        return { ...m, personnes: pm, enCours: ops };
      });
      const ops = opsDe((o) => o.posteChargeId === p.id && !o.machineId, lib);
      return { ...p, personnes, machines: mach, enCours: ops };
    };

    const resultatSites = sites.map((s: any) => {
      const at = ateliers.filter((a: any) => a.siteId === s.id).map((a: any) => {
        const personnes = affDe((x) => x.atelierId === a.id, a.code);
        personnes.forEach((x) => affectesIds.add(x.employeId));
        return {
          ...a, personnes,
          postes: postes.filter((p: any) => p.atelierId === a.id).map(construirePoste),
          magasins: [] as any[],
        };
      });
      const postesSansAtelier = postes.filter((p: any) => p.siteId === s.id && !ateliers.some((a: any) => a.id === p.atelierId)).map(construirePoste);
      const mags = magasins.filter((m: any) => m.siteId === s.id).map((m: any) => {
        const personnes = affDe((a) => a.magasinId === m.id, m.code);
        personnes.forEach((x) => affectesIds.add(x.employeId));
        return { ...m, personnes };
      });
      return { ...s, ateliers: at, postesSansAtelier, magasins: mags };
    }).filter((s: any) => siteId || s.ateliers.length || s.postesSansAtelier.length || s.magasins.length);

    const nonAffectes = employes
      .filter((e: any) => !affectesIds.has(e.id))
      .filter((e: any) => !equipeId || e.equipeId === equipeId)
      .map((e: any) => {
        const eq = e.equipeId ? eqParId.get(e.equipeId) : null;
        return { ...e, equipe: eq ? { code: eq.code, couleur: eq.couleur } : null, jour: statutJour(e.id, eq) };
      });

    // Couverture : ressources sans personne habilitée
    const habilites = (c: Cible) => new Set(habilitations.filter((h: any) => !h.expiree && (
      (c.machineId && (h.machineId === c.machineId || h.posteChargeId === machinesParId.get(c.machineId)?.posteChargeId)) ||
      (c.posteChargeId && h.posteChargeId === c.posteChargeId) ||
      (c.magasinId && h.magasinId === c.magasinId))).map((h: any) => h.employeId)).size;
    for (const m of machines) if (habilites({ machineId: m.id }) === 0) alertes.push({ niveau: 'ATTENTION', message: `Personne n'est habilité sur la machine ${m.code}`, ressource: m.code });
    for (const m of machines) if (habilites({ machineId: m.id }) === 1) alertes.push({ niveau: 'INFO', message: `Une seule personne habilitée sur ${m.code} (pas de remplaçant)`, ressource: m.code });

    const toutes = [...affectesIds];
    const stats = {
      effectif: employes.length,
      affectes: toutes.length,
      nonAffectes: nonAffectes.length,
      absents: employes.filter((e: any) => absParEmp.has(e.id)).length,
      presents: employes.filter((e: any) => presParEmp.has(e.id)).length,
      operationsEnCours: enCours.length,
      alertes: alertes.filter((a) => a.niveau !== 'INFO').length,
    };
    const ordre = { ERREUR: 0, ATTENTION: 1, INFO: 2 };
    alertes.sort((a, b) => ordre[a.niveau] - ordre[b.niveau]);
    return { date, estAujourdhui, sites: resultatSites, nonAffectes, alertes, stats, equipes };
  }

  // ── Candidats pour une ressource ────────────────────────────────────────
  async candidats(q: { posteChargeId?: string; machineId?: string; magasinId?: string; date?: string }) {
    const cible: Cible = { posteChargeId: uuidOpt(q.posteChargeId), machineId: uuidOpt(q.machineId), magasinId: uuidOpt(q.magasinId) };
    if ([cible.posteChargeId, cible.machineId, cible.magasinId].filter(Boolean).length !== 1) {
      throw new BadRequestException('Indiquez un poste, une machine ou un magasin');
    }
    const date = dateValide(q.date);
    const rows: any[] = await this.db.query(`
      WITH h AS (
        SELECT h.employe_id, h.niveau, (h.date_expiration IS NOT NULL AND h.date_expiration < $4::date) AS expiree,
               h.date_expiration::text AS date_expiration,
               CASE WHEN h.machine_id IS NOT NULL THEN 'MACHINE' WHEN h.poste_charge_id IS NOT NULL THEN 'POSTE' ELSE 'MAGASIN' END AS via
        FROM habilitations h
        WHERE h.date_obtention <= $4::date AND (
          ($1::uuid IS NOT NULL AND (h.machine_id = $1 OR h.poste_charge_id = (SELECT poste_charge_id FROM machines WHERE id = $1)))
          OR ($2::uuid IS NOT NULL AND (h.poste_charge_id = $2 OR h.machine_id IN (SELECT id FROM machines WHERE poste_charge_id = $2)))
          OR ($3::uuid IS NOT NULL AND h.magasin_id = $3))
      )
      SELECT e.id, e.matricule, e.nom, e.prenom, e.poste AS fonction, q.code AS "equipeCode", q.couleur AS "equipeCouleur",
             h.niveau, h.expiree, h.date_expiration AS "dateExpiration", h.via,
             (SELECT type_absence::text FROM conges c WHERE c.employe_id = e.id AND c.statut = 'APPROUVE' AND $4::date BETWEEN c.date_debut AND c.date_fin LIMIT 1) AS absence,
             (SELECT string_agg(COALESCE(m.code, pc.code, mg.code, at.code), ', ')
                FROM affectations a
                LEFT JOIN machines m ON m.id = a.machine_id LEFT JOIN postes_charge pc ON pc.id = a.poste_charge_id
                LEFT JOIN magasins mg ON mg.id = a.magasin_id LEFT JOIN ateliers at ON at.id = a.atelier_id
               WHERE a.employe_id = e.id AND a.date_debut <= $4::date AND (a.date_fin IS NULL OR a.date_fin >= $4::date)) AS "affecteA",
             (SELECT COUNT(*)::int FROM of_operations op WHERE op.operateur_id = e.id AND op.statut = 'TERMINEE'
                AND (($1::uuid IS NOT NULL AND op.machine_id = $1) OR ($2::uuid IS NOT NULL AND op.poste_charge_id = $2))) AS "operationsRealisees"
      FROM h JOIN employes e ON e.id = h.employe_id AND e.statut = 'ACTIF'
      LEFT JOIN equipes q ON q.id = e.equipe_id
      ORDER BY h.expiree, CASE h.niveau WHEN 'FORMATEUR' THEN 0 WHEN 'EXPERT' THEN 1 WHEN 'AUTONOME' THEN 2 ELSE 3 END, e.nom`,
      [cible.machineId, cible.posteChargeId, cible.magasinId, date]);
    // un employé peut remonter via machine + poste : garder la meilleure ligne
    const vus = new Set<string>();
    return rows.filter((r) => (vus.has(r.id) ? false : (vus.add(r.id), true)))
      .map((r) => ({ ...r, disponible: !r.absence && !r.expiree }));
  }

  // ── Activité réelle : qui a fait quoi ───────────────────────────────────
  async activite(q: { employeId?: string; posteChargeId?: string; machineId?: string; magasinId?: string; debut?: string; fin?: string }) {
    const fin = dateValide(q.fin);
    const debut = q.debut ? dateValide(q.debut) : (() => {
      const d = new Date(`${fin}T12:00:00`); d.setDate(d.getDate() - 6);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    if (fin < debut) throw new BadRequestException('Période invalide');
    const emp = uuidOpt(q.employeId, 'Employé');
    const poste = uuidOpt(q.posteChargeId, 'Poste');
    const machine = uuidOpt(q.machineId, 'Machine');
    const magasin = uuidOpt(q.magasinId, 'Magasin');
    const prod = !magasin;          // un filtre magasin exclut la production
    const stock = !poste && !machine;

    const [ops, mvts, arrets, presences] = await Promise.all([
      prod ? this.db.query(`
        SELECT 'OPERATION' AS type, op.id, op.date_debut_reelle AS debut, op.date_fin_reelle AS fin, op.statut,
               op.operateur_id AS "employeId", e.prenom || ' ' || e.nom AS personne, e.matricule,
               o.reference AS "ofReference", o.id AS "ofId", ar.reference AS article, op.numero_op AS "numeroOp", op.libelle,
               pc.code AS poste, m.code AS machine, op.qte_bonne AS "qteBonne", op.qte_rebut AS "qteRebut",
               op.temps_reel_min AS "tempsMin", op.temps_prevu_min AS "tempsPrevuMin"
        FROM of_operations op
        JOIN ordres_fabrication o ON o.id = op.of_id
        LEFT JOIN articles ar ON ar.id = o.article_id
        LEFT JOIN employes e ON e.id = op.operateur_id
        LEFT JOIN postes_charge pc ON pc.id = op.poste_charge_id
        LEFT JOIN machines m ON m.id = op.machine_id
        WHERE op.date_debut_reelle IS NOT NULL
          AND op.date_debut_reelle < $2::date + 1 AND COALESCE(op.date_fin_reelle, now()::timestamp) >= $1::date
          AND ($3::uuid IS NULL OR op.operateur_id = $3)
          AND ($4::uuid IS NULL OR op.poste_charge_id = $4)
          AND ($5::uuid IS NULL OR op.machine_id = $5)
        ORDER BY op.date_debut_reelle DESC LIMIT 500`, [debut, fin, emp, poste, machine]) : Promise.resolve([]),
      stock ? this.db.query(`
        SELECT 'MOUVEMENT' AS type, ms.id, ms.created_at AS debut, NULL AS fin,
               e.id AS "employeId", COALESCE(e.prenom || ' ' || e.nom, u.prenom || ' ' || u.nom, u.email) AS personne, e.matricule,
               ms.type_mouvement::text AS "typeMouvement", ms.sens, ms.quantite, ar.reference AS article, ar.designation,
               l.numero AS lot, mg.code AS magasin, em.code AS emplacement, ms.origine_type AS "origineType", ms.commentaire
        FROM mouvements_stock ms
        JOIN articles ar ON ar.id = ms.article_id
        LEFT JOIN lots l ON l.id = ms.lot_id
        LEFT JOIN emplacements em ON em.id = ms.emplacement_id
        LEFT JOIN magasins mg ON mg.id = em.magasin_id
        LEFT JOIN utilisateurs u ON u.id = ms.created_by
        LEFT JOIN employes e ON e.utilisateur_id = ms.created_by
        WHERE ms.created_at >= $1::date AND ms.created_at < $2::date + 1
          AND ms.type_mouvement::text <> 'RESERVATION'
          AND ($3::uuid IS NULL OR e.id = $3)
          AND ($4::uuid IS NULL OR em.magasin_id = $4)
          AND ($3::uuid IS NOT NULL OR $4::uuid IS NOT NULL OR ms.created_by IS NOT NULL)
        ORDER BY ms.created_at DESC LIMIT 500`, [debut, fin, emp, magasin]).catch(() => []) : Promise.resolve([]),
      prod ? this.db.query(`
        SELECT 'ARRET' AS type, a.id, a.date_debut AS debut, a.date_fin AS fin,
               e.id AS "employeId", COALESCE(e.prenom || ' ' || e.nom, u.prenom || ' ' || u.nom, CASE WHEN a.source = 'AUTO' THEN 'Machine (automatique)' END) AS personne,
               e.matricule, pc.code AS poste, m.code AS machine, mo.libelle AS motif, a.duree_min AS "dureeMin", a.source, a.commentaire
        FROM arrets_production a
        LEFT JOIN postes_charge pc ON pc.id = a.poste_charge_id
        LEFT JOIN machines m ON m.id = a.machine_id
        LEFT JOIN motifs mo ON mo.id = a.motif_id
        LEFT JOIN utilisateurs u ON u.id = a.created_by
        LEFT JOIN employes e ON e.utilisateur_id = a.created_by
        WHERE a.date_debut >= $1::date AND a.date_debut < $2::date + 1
          AND ($3::uuid IS NULL OR e.id = $3)
          AND ($4::uuid IS NULL OR a.poste_charge_id = $4)
          AND ($5::uuid IS NULL OR a.machine_id = $5)
        ORDER BY a.date_debut DESC LIMIT 300`, [debut, fin, emp, poste, machine]) : Promise.resolve([]),
      emp ? this.db.query(`
        SELECT date_presence::text AS date, to_char(heure_entree,'HH24:MI') AS entree, to_char(heure_sortie,'HH24:MI') AS sortie,
               heures_travaillees AS heures, heures_sup AS "heuresSup", type_journee AS "typeJournee"
        FROM presences WHERE employe_id = $1 AND date_presence BETWEEN $2::date AND $3::date ORDER BY date_presence DESC`, [emp, debut, fin]) : Promise.resolve([]),
    ]);

    const evenements = [...ops, ...mvts, ...arrets]
      .sort((a: any, b: any) => new Date(b.debut).getTime() - new Date(a.debut).getTime());

    // Synthèse par personne
    const parPersonne = new Map<string, any>();
    for (const e of evenements as any[]) {
      const cle = e.employeId || e.personne || 'Non attribué';
      const s = parPersonne.get(cle) ?? {
        employeId: e.employeId ?? null, personne: e.personne || 'Non attribué', matricule: e.matricule ?? null,
        operations: 0, minutes: 0, qteBonne: 0, qteRebut: 0, mouvements: 0, arrets: 0, ressources: new Set<string>(),
      };
      if (e.type === 'OPERATION') {
        s.operations++; s.minutes += Number(e.tempsMin || 0); s.qteBonne += Number(e.qteBonne || 0); s.qteRebut += Number(e.qteRebut || 0);
        s.ressources.add(e.machine || e.poste);
      } else if (e.type === 'MOUVEMENT') { s.mouvements++; if (e.magasin) s.ressources.add(e.magasin); }
      else { s.arrets++; }
      parPersonne.set(cle, s);
    }
    const synthese = [...parPersonne.values()]
      .map((s) => ({ ...s, heures: Math.round(s.minutes / 6) / 10, ressources: [...s.ressources].filter(Boolean) }))
      .sort((a, b) => b.operations - a.operations || b.mouvements - a.mouvements);

    return { debut, fin, evenements, synthese, presences };
  }

  // ── Fiche employé : où il travaille, ce qu'il sait faire, ce qu'il a fait ──
  async fiche(id: string) {
    const r = await this.db.query(`
      SELECT e.id, e.matricule, e.nom, e.prenom, e.email, e.telephone, e.poste AS fonction, e.service,
             e.statut::text AS statut, e.type_contrat::text AS "typeContrat", e.date_embauche::text AS "dateEmbauche",
             e.site_id AS "siteId", s.nom AS "siteNom", e.atelier_id AS "atelierId", at.nom AS "atelierNom",
             e.equipe_id AS "equipeId", q.code AS "equipeCode", q.libelle AS "equipeLibelle", q.couleur AS "equipeCouleur",
             to_char(q.heure_debut,'HH24:MI') || '–' || to_char(q.heure_fin,'HH24:MI') AS horaire,
             e.utilisateur_id AS "utilisateurId", u.email AS "utilisateurEmail", u.role AS "utilisateurRole"
      FROM employes e
      LEFT JOIN sites s ON s.id = e.site_id
      LEFT JOIN ateliers at ON at.id = e.atelier_id
      LEFT JOIN equipes q ON q.id = e.equipe_id
      LEFT JOIN utilisateurs u ON u.id = e.utilisateur_id
      WHERE e.id = $1`, [id]);
    if (!r.length) throw new NotFoundException('Employé introuvable');
    const [habilitations, affectations, activite, absence, planifie] = await Promise.all([
      this.listerHabilitations({ employeId: id }),
      this.listerAffectations({ toutes: 'true', employeId: id }),
      this.activite({ employeId: id }),
      absenceDuJour(this.db, id),
      // Travail confié : ordres de travail à faire / en cours, OF dont il est responsable
      this.db.query(`
        SELECT 'OPERATION' AS type, o.id AS "ofId", o.reference AS "ofReference", a.reference AS article, a.designation,
               c.libelle AS couleur, c.hex, op.numero_op AS "numeroOp", op.libelle, op.statut,
               COALESCE(m.code, p.code) AS ressource, o.date_debut_prevue AS "debutPrevu", op.temps_prevu_min AS "tempsPrevuMin"
        FROM of_operations op JOIN ordres_fabrication o ON o.id = op.of_id
        JOIN articles a ON a.id = o.article_id LEFT JOIN couleurs c ON c.id = a.couleur_id
        JOIN postes_charge p ON p.id = op.poste_charge_id LEFT JOIN machines m ON m.id = op.machine_id
        WHERE op.operateur_id = $1 AND op.statut <> 'TERMINEE' AND o.statut NOT IN ('CLOS','ANNULE')
        UNION ALL
        SELECT 'RESPONSABLE', o.id, o.reference, a.reference, a.designation, c.libelle, c.hex, NULL, 'Responsable de l''OF', o.statut::text,
               NULL, o.date_debut_prevue, NULL
        FROM ordres_fabrication o JOIN articles a ON a.id = o.article_id LEFT JOIN couleurs c ON c.id = a.couleur_id
        WHERE o.responsable_id = $1 AND o.statut NOT IN ('CLOS','ANNULE')
        ORDER BY "debutPrevu" NULLS LAST, "ofReference", "numeroOp" NULLS FIRST`, [id]),
    ]);
    return {
      ...r[0], absenceAujourdhui: absence, habilitations, planifie,
      affectationsEnCours: affectations.filter((a: any) => a.enCours),
      historiqueAffectations: affectations.filter((a: any) => !a.enCours),
      activite,
    };
  }

  async lierCompte(id: string, dto: LienCompteDto) {
    const utilisateurId = dto.utilisateurId ?? null;
    if (utilisateurId) {
      const [u] = await this.db.query(`
        SELECT u.id, e.id AS emp, e.prenom || ' ' || e.nom AS nom FROM utilisateurs u
        LEFT JOIN employes e ON e.utilisateur_id = u.id WHERE u.id = $1`, [utilisateurId]);
      if (!u) throw new NotFoundException('Compte utilisateur introuvable');
      if (u.emp && u.emp !== id) throw new ConflictException(`Ce compte est déjà lié à ${u.nom}`);
    }
    await this.db.query(`UPDATE employes SET utilisateur_id = $2, updated_at = now() WHERE id = $1 RETURNING id`, [id, utilisateurId]);
    return this.fiche(id);
  }

  async modifierOrganisationEmploye(id: string, dto: OrganisationEmployeDto) {
    await this.db.query(`
      UPDATE employes SET
        equipe_id = CASE WHEN $4 THEN $2::uuid ELSE equipe_id END,
        atelier_id = CASE WHEN $5 THEN $3::uuid ELSE atelier_id END,
        updated_at = now()
      WHERE id = $1`, [id, dto.equipeId ?? null, dto.atelierId ?? null, dto.equipeId !== undefined, dto.atelierId !== undefined]);
    return this.fiche(id);
  }

  /** Fiche de l'utilisateur connecté (opérateur) */
  async moi(userId: string) {
    const e = await employeDuCompte(this.db, userId);
    if (!e) return { employe: null, affectations: [], habilitations: [] };
    const [affectations, habilitations] = await Promise.all([
      this.listerAffectations({ employeId: e.id }),
      this.listerHabilitations({ employeId: e.id }),
    ]);
    return { employe: e, affectations, habilitations };
  }

  // ── utilitaires ─────────────────────────────────────────────────────────
  private uneCible(dto: Cible, atelierAutorise: boolean) {
    const n = [dto.posteChargeId, dto.machineId, dto.magasinId, atelierAutorise ? dto.atelierId : null].filter(Boolean).length;
    if (n !== 1) {
      throw new BadRequestException(atelierAutorise
        ? 'Choisissez une seule ressource : poste, machine, magasin ou atelier'
        : 'Choisissez une seule ressource : poste, machine ou magasin');
    }
  }

  private async employeActif(id: string) {
    const r = await this.db.query(`SELECT id, nom, prenom, statut::text AS statut FROM employes WHERE id = $1`, [id]);
    if (!r.length) throw new NotFoundException('Employé introuvable');
    if (r[0].statut !== 'ACTIF') throw new BadRequestException(`Employé ${r[0].prenom} ${r[0].nom} non actif (${r[0].statut})`);
    return r[0];
  }

  private erreurUnique(e: any, message: string): never {
    if (e?.code === '23505') throw new ConflictException(message);
    if (e?.code === '23503') throw new BadRequestException('Référence inexistante (employé, ressource ou site)');
    throw e;
  }
}

// ── Contrôleur ───────────────────────────────────────────────────────────────
@ApiTags('RH — Organisation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('rh')
export class OrganisationController {
  constructor(private readonly svc: OrganisationService) {}

  @Get('referentiels') referentiels(@Query('siteId') siteId?: string) { return this.svc.referentiels(siteId); }
  @Get('moi') @ApiOperation({ summary: 'Fiche employé liée au compte connecté' })
  moi(@CurrentUser() u: JwtUser) { return this.svc.moi(u.id); }

  @Get('organisation') @ApiOperation({ summary: 'Plan du jour : qui est où (ateliers, postes, machines, magasins)' })
  organisation(@Query() q: any) { return this.svc.organisation(q); }

  @Get('activite') @ApiOperation({ summary: 'Qui a fait quoi : opérations, mouvements de stock, arrêts' })
  activite(@Query() q: any) { return this.svc.activite(q); }

  @Get('candidats') @ApiOperation({ summary: 'Personnes habilitées pour une ressource, avec disponibilité' })
  candidats(@Query() q: any) { return this.svc.candidats(q); }

  // Équipes
  @Get('equipes') equipes() { return this.svc.listerEquipes(); }
  @Post('equipes') @Roles(...ROLES_ECRITURE) creerEquipe(@Body() dto: EquipeDto) { return this.svc.creerEquipe(dto); }
  @Put('equipes/:id') @Roles(...ROLES_ECRITURE) modifierEquipe(@Param('id') id: string, @Body() dto: ModifierEquipeDto) { return this.svc.modifierEquipe(this.id(id), dto); }
  @Delete('equipes/:id') @Roles(...ROLES_ECRITURE) supprimerEquipe(@Param('id') id: string) { return this.svc.supprimerEquipe(this.id(id)); }

  // Habilitations
  @Get('habilitations') habilitations(@Query() q: any) { return this.svc.listerHabilitations(q); }
  @Get('habilitations/matrice') matrice(@Query('siteId') siteId?: string) { return this.svc.matrice(siteId); }
  @Post('habilitations') @Roles(...ROLES_ECRITURE) creerHab(@Body() dto: HabilitationDto) { return this.svc.creerHabilitation(dto); }
  @Put('habilitations/:id') @Roles(...ROLES_ECRITURE) modifierHab(@Param('id') id: string, @Body() dto: ModifierHabilitationDto) { return this.svc.modifierHabilitation(this.id(id), dto); }
  @Delete('habilitations/:id') @Roles(...ROLES_ECRITURE) supprimerHab(@Param('id') id: string) { return this.svc.supprimerHabilitation(this.id(id)); }

  // Affectations
  @Get('affectations') affectations(@Query() q: any) { return this.svc.listerAffectations(q); }
  @Post('affectations') @Roles(...ROLES_ECRITURE) creerAff(@Body() dto: AffectationDto, @CurrentUser() u: JwtUser) { return this.svc.creerAffectation(dto, u.id); }
  @Put('affectations/:id') @Roles(...ROLES_ECRITURE) modifierAff(@Param('id') id: string, @Body() dto: ModifierAffectationDto) { return this.svc.modifierAffectation(this.id(id), dto); }
  @Put('affectations/:id/terminer') @Roles(...ROLES_ECRITURE) terminerAff(@Param('id') id: string, @Body() dto: TerminerAffectationDto) { return this.svc.terminerAffectation(this.id(id), dto); }
  @Delete('affectations/:id') @Roles(...ROLES_ECRITURE) supprimerAff(@Param('id') id: string) { return this.svc.supprimerAffectation(this.id(id)); }

  // Fiche employé
  @Get('employes/:id/fiche') fiche(@Param('id') id: string) { return this.svc.fiche(this.id(id)); }
  @Put('employes/:id/compte') @Roles(UserRole.ADMIN, UserRole.DIRECTEUR) lier(@Param('id') id: string, @Body() dto: LienCompteDto) { return this.svc.lierCompte(this.id(id), dto); }
  @Put('employes/:id/organisation') @Roles(...ROLES_ECRITURE) orgEmp(@Param('id') id: string, @Body() dto: OrganisationEmployeDto) { return this.svc.modifierOrganisationEmploye(this.id(id), dto); }

  private id(v: string) { return uuidOpt(v, 'Identifiant') as string; }
}
