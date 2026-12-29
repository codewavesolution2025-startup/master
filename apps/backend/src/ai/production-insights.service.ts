import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { JwtUser } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { analyserProduction, IntervalleProduction } from './production-insights';
import { UUID_PG_REGEX } from '../common/validators/is-uuid';
import { analyserMaintenance } from './maintenance-insights';

@Injectable()
export class ProductionInsightsService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async machinePourScenario(user: JwtUser, machineId: string) {
    if (!user.siteId && user.role !== UserRole.ADMIN) throw new ForbiddenException('Aucun site autorisé');
    if (!machineId || !UUID_PG_REGEX.test(machineId)) throw new BadRequestException('Machine invalide');
    const [machine] = await this.db.query(`
      SELECT m.id, m.code, m.nom, s.code AS site_code, c.cadence_nominale
      FROM machines m JOIN connexions_machine c ON c.machine_id = m.id
      JOIN postes_charge p ON p.id = m.poste_charge_id JOIN sites s ON s.id = p.site_id
      WHERE m.id = $1 AND ($2::uuid IS NULL OR p.site_id = $2)`, [machineId, user.siteId]);
    if (!machine) throw new NotFoundException('Machine introuvable pour ce site');
    return { id: machine.id, code: machine.code, nom: machine.nom, siteCode: machine.site_code,
      cadenceNominale: Number(machine.cadence_nominale) };
  }

  async maintenance(user: JwtUser) {
    if (!user.siteId && user.role !== UserRole.ADMIN) throw new ForbiddenException('Aucun site autorisé');
    const maintenant = new Date();
    const dates = [14, 7, 0].map(j => new Date(maintenant.getTime() - j * 86_400_000).toISOString().slice(0, -1));
    const lignes: any[] = await this.db.query(`
      SELECT m.id, m.code, m.nom, c.protocole, c.etat_courant, c.alarme_courante, c.actif, c.derniere_communication,
             COALESCE(h.defauts_recents,0) AS defauts_recents, COALESCE(h.defauts_avant,0) AS defauts_avant,
             hist.premier, COALESCE(pn.retard,0) AS retard, COALESCE(iv.en_cours,0) AS en_cours
      FROM connexions_machine c JOIN machines m ON m.id = c.machine_id
      JOIN postes_charge p ON p.id = m.poste_charge_id
      LEFT JOIN LATERAL (
        SELECT min(horodatage) AS premier,
          count(*) FILTER (WHERE etat = 'DEFAUT' AND precedent IS DISTINCT FROM 'DEFAUT' AND horodatage >= $3::timestamp) AS defauts_recents,
          count(*) FILTER (WHERE etat = 'DEFAUT' AND precedent IS DISTINCT FROM 'DEFAUT' AND horodatage < $3::timestamp) AS defauts_avant
        FROM (
          SELECT horodatage, etat, lag(etat) OVER (ORDER BY horodatage, id) AS precedent
          FROM evenements_machine WHERE machine_id = m.id AND type = 'ETAT'
            AND donnees->>'protocoleSource' = c.protocole
            AND horodatage >= $2::timestamp AND horodatage <= $4::timestamp
        ) ev
      ) h ON true
      LEFT JOIN LATERAL (SELECT min(horodatage) AS premier FROM evenements_machine
        WHERE machine_id = m.id AND donnees->>'protocoleSource' = c.protocole
          AND horodatage >= $2::timestamp AND horodatage <= $4::timestamp) hist ON true
      LEFT JOIN LATERAL (SELECT count(*) AS retard FROM plans_maintenance
        WHERE machine_id = m.id AND actif AND prochaine_echeance < $4::timestamp::date) pn ON true
      LEFT JOIN LATERAL (SELECT count(*) AS en_cours FROM interventions_maintenance
        WHERE machine_id = m.id AND statut = 'EN_COURS') iv ON true
      WHERE ($1::uuid IS NULL OR p.site_id = $1) ORDER BY m.code`, [user.siteId, ...dates]);
    return { calculeLe: maintenant.toISOString(), machines: lignes.map(m => {
      const enLigne = !!m.actif && !!m.derniere_communication && maintenant.getTime() - new Date(m.derniere_communication).getTime() <= 60_000;
      const minutesObservation = m.premier ? Math.max(0, (maintenant.getTime() - new Date(m.premier).getTime()) / 60_000) : 0;
      const mesures = { defauts7j: Number(m.defauts_recents), defautsPrecedents: Number(m.defauts_avant),
        minutesObservation, echeancesDepassees: Number(m.retard), interventionEnCours: Number(m.en_cours) > 0,
        alarmeActive: m.etat_courant === 'DEFAUT' || !!m.alarme_courante, enLigne };
      return { machineId: m.id, code: m.code, nom: m.nom, protocole: m.protocole, mesures, ...analyserMaintenance(mesures) };
    }) };
  }

  async analyser(user: JwtUser) {
    if (!user.siteId && user.role !== UserRole.ADMIN) throw new ForbiddenException('Aucun site autorisé');
    const maintenant = new Date();
    const fin = Math.floor(maintenant.getTime() / 300_000) * 300_000;
    // Les horodatages IoT sont stockés en UTC dans un timestamp sans fuseau.
    const debutSql = new Date(fin - 15 * 300_000).toISOString().slice(0, -1);
    const finSql = new Date(fin).toISOString().slice(0, -1);
    const machines: any[] = await this.db.query(`
      SELECT m.id, m.code, m.nom, c.protocole, c.etat_courant, c.actif, c.derniere_communication,
             op.reference AS of_reference, op.reste
      FROM connexions_machine c JOIN machines m ON m.id = c.machine_id
      JOIN postes_charge p ON p.id = m.poste_charge_id
      LEFT JOIN LATERAL (
        SELECT f.reference, GREATEST(0, f.quantite_prevue - o.qte_bonne) AS reste
        FROM of_operations o JOIN ordres_fabrication f ON f.id = o.of_id
        WHERE o.statut = 'EN_COURS' AND (o.machine_id = m.id OR
          (o.machine_id IS NULL AND o.poste_charge_id = m.poste_charge_id))
        ORDER BY (o.machine_id = m.id) DESC NULLS LAST, o.date_debut_reelle DESC NULLS LAST LIMIT 1
      ) op ON true
      WHERE ($1::uuid IS NULL OR p.site_id = $1) ORDER BY m.code`, [user.siteId]);
    const mesures = await this.db.query(`
      SELECT e.machine_id, floor(extract(epoch FROM e.horodatage) / 300) * 300 AS seconde,
             SUM(COALESCE(e.quantite_bonne,0)) AS bonnes, SUM(COALESCE(e.quantite_rebut,0)) AS rebuts
      FROM evenements_machine e JOIN machines m ON m.id = e.machine_id
      JOIN connexions_machine c ON c.machine_id = m.id
      JOIN postes_charge p ON p.id = m.poste_charge_id
      WHERE ($1::uuid IS NULL OR p.site_id = $1) AND e.horodatage >= $2::timestamp
        AND e.horodatage < $3::timestamp AND e.donnees->>'protocoleSource' = c.protocole
        AND (e.quantite_bonne IS NOT NULL OR e.quantite_rebut IS NOT NULL)
      GROUP BY e.machine_id, floor(extract(epoch FROM e.horodatage) / 300)`, [user.siteId, debutSql, finSql]);
    const groupes = new Map<string, IntervalleProduction[]>();
    for (const m of mesures) {
      const liste = groupes.get(m.machine_id) || [];
      liste.push({ debut: new Date(Number(m.seconde) * 1000).toISOString(), bonnes: Number(m.bonnes), rebuts: Number(m.rebuts) });
      groupes.set(m.machine_id, liste);
    }
    return {
      calculeLe: maintenant.toISOString(),
      machines: machines.map((m: any) => {
        const enLigne = !!m.actif && !!m.derniere_communication && maintenant.getTime() - new Date(m.derniere_communication).getTime() <= 60_000;
        const analyse = analyserProduction(groupes.get(m.id) || [], maintenant, m.reste == null ? undefined : Number(m.reste));
        if (!enLigne || m.etat_courant !== 'MARCHE') analyse.heuresRestantes = null;
        return { machineId: m.id, code: m.code, nom: m.nom, protocole: m.protocole, enLigne,
          ofReference: m.of_reference, reste: m.reste == null ? null : Number(m.reste), ...analyse };
      }),
    };
  }
}
