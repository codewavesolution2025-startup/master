import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { JwtUser } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { UUID_PG_REGEX } from '../common/validators/is-uuid';
import { ProductionInsightsService } from '../ai/production-insights.service';
import { analyserMaintenance } from '../ai/maintenance-insights';
import { scenarioProduction } from '../ai/production-insights';
import { DeriveQualiteService } from '../qualite/derive-qualite.module';
import { construireConseils } from './intelligence-dashboard';

@Injectable()
export class IntelligenceDashboardService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly production: ProductionInsightsService,
    private readonly qualite: DeriveQualiteService) {}

  async calculer(user: JwtUser, siteDemande?: string, simulation = false) {
    if (siteDemande && !UUID_PG_REGEX.test(siteDemande)) throw new BadRequestException('Site invalide');
    if (user.role !== UserRole.ADMIN && (!user.siteId || (siteDemande && siteDemande !== user.siteId))) throw new ForbiddenException('Site non autorisé');
    const sites: { id: string; code: string; nom: string; simulateur: boolean }[] = await this.db.query(`SELECT s.id, s.code, s.nom,
      EXISTS (SELECT 1 FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id JOIN connexions_machine c ON c.machine_id=m.id
        WHERE p.site_id=s.id AND c.protocole='SIMULATEUR') AS simulateur FROM sites s
      WHERE actif AND ($1::uuid IS NULL OR id=$1) ORDER BY code`, [user.role === UserRole.ADMIN ? null : user.siteId]);
    const site = sites.find(s => s.id === (siteDemande || user.siteId)) || (!siteDemande ?
      (simulation ? sites.find(s => s.simulateur) : undefined) || sites[0] : undefined);
    if (!site) throw new NotFoundException('Site actif introuvable');
    const scoped = { ...user, siteId: site.id };
    const resultats = await Promise.allSettled([
      this.production.maintenance(scoped), this.production.analyser(scoped), this.qualite.calculer(scoped, site.id),
      this.db.query(`SELECT m.code FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id
        JOIN connexions_machine c ON c.machine_id=m.id WHERE p.site_id=$1 AND c.protocole='SIMULATEUR'`, [site.id]),
    ]);
    const noms = ['Maintenance', 'Production', 'Qualité', 'Sources machines'];
    const indisponibles = resultats.flatMap((r, i) => r.status === 'rejected' ? [noms[i]] : []);
    const valeur = (i: number): any => { const r = resultats[i]; return r.status === 'fulfilled' ? r.value : null; };
    const simulees = new Set((valeur(3) || []).map((m: any) => m.code));
    const estSimulee = (m: any) => m.protocole === 'SIMULATEUR';
    const maintenance = (valeur(0)?.machines || []).filter((m: any) => estSimulee(m) === simulation);
    const production = (valeur(1)?.machines || []).filter((m: any) => estSimulee(m) === simulation);
    const qualite = valeur(3) ? (valeur(2)?.series || []).filter((q: any) => simulees.has(q.machine) === simulation) : [];
    const conseils = construireConseils(maintenance, production, qualite, simulation);
    const affichables = ['MAINTENANCE', 'PRODUCTION', 'QUALITE'].flatMap(d => conseils.filter(c => c.domaine === d).slice(0, 8));
    return { calculeLe: new Date().toISOString(), site, sites, conseils: affichables, total: conseils.length,
      urgents: conseils.filter(c => c.niveau === 'URGENT').length, indisponibles, seriesQualite: qualite.length, machinesSuivies: maintenance.length,
      qualiteTronquee: valeur(2)?.tronque || false, simule: simulation };
  }

  demo() {
    const mesures = { defauts7j: 0, defautsPrecedents: 0, minutesObservation: 20_160,
      echeancesDepassees: 0, interventionEnCours: false, alarmeActive: true, enLigne: true };
    const maintenance = [{ machineId: 'demo1', code: 'DEMO-ROBOT-01', ...analyserMaintenance(mesures) }];
    const production = [{ machineId: 'demo2', code: 'DEMO-ROBOT-02', ofReference: 'OF-DEMO-02', enLigne: true,
      ...scenarioProduction('CADENCE', new Date()) }];
    const conseils = construireConseils(maintenance, production, this.qualite.demo().series, true);
    return { calculeLe: new Date().toISOString(), conseils, total: conseils.length, urgents: conseils.filter(c => c.niveau === 'URGENT').length, indisponibles: [],
      machinesSuivies: 2, seriesQualite: 1, qualiteTronquee: false, simule: true };
  }
}
