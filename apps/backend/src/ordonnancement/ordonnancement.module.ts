import { BadRequestException, Controller, Get, Injectable, Module, Query, ForbiddenException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { AiModule } from '../ai/ai.module';
import { ProductionInsightsService } from '../ai/production-insights.service';
import { OperationPlan, proposerPlanning, RessourcePlan } from './ordonnancement';
import { plagesPoste, HorairePoste } from './calendrier';
import { createHash } from 'crypto';

@Injectable()
export class OrdonnancementService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly insights: ProductionInsightsService) {}

  async preparer(user: JwtUser, heures: number, inclureSimulation: boolean, instant = Date.now()) {
    if (!user.siteId && user.role !== UserRole.ADMIN) throw new ForbiddenException('Aucun site autorisé');
    if (![8, 24, 48].includes(heures)) throw new BadRequestException('Horizon invalide');
    const now = instant;
    const verification = Date.now();
    const [machines, ops, maintenance, sansOperations, horaires, fermetures] = await Promise.all([
      this.db.query(`SELECT m.id, m.code, m.poste_charge_id, p.site_id, m.etat, m.actif, c.protocole,
        c.actif AS connexion_active, c.etat_courant, c.alarme_courante, c.derniere_communication
        FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id
        LEFT JOIN connexions_machine c ON c.machine_id=m.id
        WHERE ($1::uuid IS NULL OR p.site_id=$1) ORDER BY m.code`, [user.siteId]),
      this.db.query(`SELECT o.id, o.of_id, o.numero_op, o.libelle, o.poste_charge_id, o.machine_id, o.statut,
        o.temps_prevu_min, o.date_debut_reelle, o.date_debut_prevue, o.date_fin_prevue AS fin_operation_prevue,
        f.reference, f.priorite, f.date_fin_prevue, g.predecesseurs
        FROM of_operations o JOIN ordres_fabrication f ON f.id=o.of_id
        LEFT JOIN operations_gamme g ON g.id=o.operation_gamme_id
        WHERE f.statut IN ('LANCE','EN_COURS') AND ($1::uuid IS NULL OR f.site_id=$1)
        ORDER BY f.priorite, f.date_fin_prevue NULLS LAST, f.reference, o.numero_op, o.id LIMIT 1001`, [user.siteId]),
      this.insights.maintenance(user),
      this.db.query(`SELECT f.reference FROM ordres_fabrication f
        WHERE f.statut IN ('LANCE','EN_COURS') AND ($1::uuid IS NULL OR f.site_id=$1)
          AND NOT EXISTS (SELECT 1 FROM of_operations o WHERE o.of_id=f.id)
        ORDER BY f.priorite, f.date_fin_prevue NULLS LAST, f.reference LIMIT 100`, [user.siteId]),
      this.db.query(`SELECT c.poste_charge_id, c.jour_semaine, c.heure_debut, c.heure_fin
        FROM calendriers_poste c JOIN postes_charge p ON p.id=c.poste_charge_id
        WHERE c.actif AND ($1::uuid IS NULL OR p.site_id=$1)`, [user.siteId]),
      this.db.query(`SELECT f.site_id, f.poste_charge_id, f.date_debut, f.date_fin FROM fermetures f
        LEFT JOIN postes_charge p ON p.id=f.poste_charge_id
        WHERE ($1::uuid IS NULL OR f.site_id=$1 OR p.site_id=$1)`, [user.siteId]),
    ]);
    if (ops.length > 1000) throw new BadRequestException('Plus de 1 000 opérations actives. Réduisez le périmètre du site.');
    const priorites = new Map(maintenance.machines.map(m => [m.machineId, m.priorite]));
    const ressources: RessourcePlan[] = machines.map((m: any) => {
      const simulee = m.protocole === 'SIMULATEUR';
      let motif = '';
      if (simulee && !inclureSimulation) motif = 'Simulation exclue du calcul';
      else if (!m.actif || m.etat !== 'DISPONIBLE') motif = 'Machine indisponible';
      else if (!m.connexion_active || !m.derniere_communication || verification - new Date(m.derniere_communication).getTime() > 60_000) motif = 'Disponibilité non vérifiée';
      else if (m.etat_courant !== 'MARCHE' || m.alarme_courante) motif = 'Arrêt ou alarme en cours';
      else if (['URGENTE', 'A_VERIFIER'].includes(priorites.get(m.id) || '')) motif = 'Contrôle maintenance recommandé';
      const horairesPoste: HorairePoste[] = horaires.filter((h: any) => h.poste_charge_id === m.poste_charge_id)
        .map((h: any) => ({ jour: h.jour_semaine, debut: h.heure_debut, fin: h.heure_fin }));
      const fermeturesPoste = fermetures.filter((f: any) => f.poste_charge_id ? f.poste_charge_id === m.poste_charge_id : f.site_id === m.site_id)
        .map((f: any) => ({ debut: new Date(f.date_debut).getTime(), fin: new Date(f.date_fin).getTime() }));
      return { id: m.id, code: m.code, posteId: m.poste_charge_id, disponible: !motif, motif, simulee,
        plages: plagesPoste(horairesPoste, fermeturesPoste, now, now + heures * 3_600_000) };
    });
    const operations: OperationPlan[] = ops.map((o: any) => {
      const duree = Number(o.temps_prevu_min || 0);
      const ecoule = o.date_debut_reelle ? Math.max(0, (now - new Date(o.date_debut_reelle).getTime()) / 60_000) : 0;
      return { id: o.id, ofId: o.of_id, reference: o.reference, numero: o.numero_op, libelle: o.libelle,
        posteId: o.poste_charge_id, machineId: o.machine_id, statut: o.statut, dureeMin: duree,
        dureeRestanteMin: Math.max(1, duree - ecoule), priorite: Number(o.priorite),
        echeance: o.date_fin_prevue instanceof Date ? o.date_fin_prevue.toISOString().slice(0, 10) : o.date_fin_prevue,
        predecesseurs: o.predecesseurs };
    });
    const empreinte = createHash('sha256').update(JSON.stringify({ operations, ressources,
      dates: ops.map((o: any) => [o.id, o.date_debut_prevue, o.fin_operation_prevue]), sansOperations })).digest('hex');
    return { now, operations, ressources, empreinte, dates: Object.fromEntries(ops.map((o: any) => [o.id,
      { debut: o.date_debut_prevue, fin: o.fin_operation_prevue }])), sansOperations: sansOperations.map((f: any) => f.reference) };
  }

  async calculer(user: JwtUser, heures: number, inclureSimulation: boolean) {
    const p = await this.preparer(user, heures, inclureSimulation);
    return { calculeLe: new Date(p.now).toISOString(), heures, inclureSimulation, sansOperations: p.sansOperations,
      ...proposerPlanning(p.operations, p.ressources, p.now, heures) };
  }
}

@Controller('production/ordonnancement')
export class OrdonnancementController {
  constructor(private readonly service: OrdonnancementService) {}
  @Get() calculer(@CurrentUser() user: JwtUser, @Query('heures') heures?: string, @Query('simulation') simulation?: string) {
    return this.service.calculer(user, heures == null ? 24 : Number(heures), simulation === 'true');
  }
  @Get('demo') demo() {
    const now = Date.now();
    const ressources: RessourcePlan[] = [
      { id: 'r1', code: 'DEMO-ROBOT-01', posteId: 'p1', disponible: true, simulee: true },
      { id: 'r2', code: 'DEMO-ROBOT-02', posteId: 'p1', disponible: false, motif: 'Contrôle maintenance recommandé', simulee: true },
    ];
    const date = new Date(now + 3 * 3_600_000).toISOString().slice(0, 10);
    const base = { posteId: 'p1', machineId: null, statut: 'A_FAIRE', dureeRestanteMin: 30, echeance: date, predecesseurs: null };
    const operations: OperationPlan[] = [
      { ...base, id: 'a', ofId: 'of1', reference: 'OF-DEMO-01', numero: 10, libelle: 'Prise de pièce', dureeMin: 30, priorite: 1 },
      { ...base, id: 'b', ofId: 'of1', reference: 'OF-DEMO-01', numero: 20, libelle: 'Dépose', dureeMin: 20, priorite: 1 },
      { ...base, id: 'c', ofId: 'of2', reference: 'OF-DEMO-02', numero: 10, libelle: 'Transfert', dureeMin: 45, priorite: 3 },
    ];
    return { calculeLe: new Date(now).toISOString(), heures: 24, inclureSimulation: true, donneesSimulees: true,
      ...proposerPlanning(operations, ressources, now, 24) };
  }
}
@Module({ imports: [AiModule], controllers: [OrdonnancementController], providers: [OrdonnancementService], exports: [OrdonnancementService] })
export class OrdonnancementModule {}
