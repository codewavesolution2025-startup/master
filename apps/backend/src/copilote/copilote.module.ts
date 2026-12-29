import { BadRequestException, Body, Controller, ForbiddenException, Injectable, Module, NotFoundException, Post } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { IsUuid } from '../common/validators/is-uuid';
import { AiModule } from '../ai/ai.module';
import { ProductionInsightsService } from '../ai/production-insights.service';
import { DeriveQualiteModule, DeriveQualiteService } from '../qualite/derive-qualite.module';
import { DashboardModule } from '../dashboard/dashboard.module';
import { IntelligenceDashboardService } from '../dashboard/intelligence-dashboard.service';
import { identifierIntention } from './intention';

class QuestionDto {
  @IsString() @MinLength(2) @MaxLength(500) question: string;
  @IsOptional() @IsUuid() siteId?: string;
  @IsOptional() @IsString() source?: string;
}
type Source = { titre: string; detail: string; chemin: string };

@Injectable()
export class CopiloteService {
  constructor(@InjectDataSource() private readonly db: DataSource, private readonly production: ProductionInsightsService,
    private readonly qualite: DeriveQualiteService, private readonly dashboard: IntelligenceDashboardService) {}

  async repondre(user: JwtUser, dto: QuestionDto) {
    if (dto.source && !['reelle', 'simulation'].includes(dto.source)) throw new BadRequestException('Source invalide');
    if (user.role !== UserRole.ADMIN && (!user.siteId || (dto.siteId && dto.siteId !== user.siteId))) throw new ForbiddenException('Site non autorisé');
    const [site] = await this.db.query(`SELECT s.id, s.code, s.nom FROM sites s WHERE s.actif AND ($1::uuid IS NULL OR s.id=$1)
      ORDER BY EXISTS (SELECT 1 FROM postes_charge p JOIN machines m ON m.poste_charge_id=p.id WHERE p.site_id=s.id) DESC, s.code LIMIT 1`, [dto.siteId || user.siteId || null]);
    if (!site) throw new NotFoundException('Site actif introuvable');
    const scoped = { ...user, siteId: site.id };
    const simulation = dto.source === 'simulation';
    const intention = identifierIntention(dto.question);
    const sources: Source[] = [];
    const ajouter = (titre: string, detail: string, chemin: string) => sources.push({ titre, detail, chemin });
    const terminer = (reponse: string) => ({ reponse, sources: sources.slice(0, 8), site, simulation, intention, calculeLe: new Date().toISOString() });
    if (intention === 'INCONNUE') return terminer('Je peux analyser les priorités, la maintenance, la production, la qualité, les stocks et les retards des OF. Posez une question sur un de ces sujets. Les actions de modification se font dans les pages de suivi.');
    if (intention === 'PRIORITES') {
      const r = await this.dashboard.calculer(scoped, site.id, simulation);
      for (const c of [...r.conseils].sort((a, b) => Number(b.niveau === 'URGENT') - Number(a.niveau === 'URGENT')).slice(0, 6))
        ajouter(`${c.titre} · ${c.objet}`, `${c.constat} ${c.action}`, c.chemin);
      if (!simulation) {
        const [retard] = await this.db.query(`SELECT count(*) AS nb FROM ordres_fabrication WHERE site_id=$1
          AND statut IN ('LANCE','EN_COURS') AND date_fin_prevue<CURRENT_DATE`, [site.id]);
        if (Number(retard.nb)) ajouter('OF en retard', `${retard.nb} OF actifs dépassent leur date prévue.`, '/production/ordres');
        const [stock] = await this.db.query(`SELECT count(*) AS nb FROM mv_stock_actuel WHERE site_id=$1 AND stock_disponible<=0`, [site.id]);
        if (Number(stock.nb)) ajouter('Ruptures de stock', `${stock.nb} ligne(s) de stock sans disponibilité.`, '/stock/alertes');
      }
      return terminer(`${r.total} signal(aux) atelier à examiner sur ${site.code}.${r.indisponibles.length ? ' Certaines analyses sont indisponibles.' : ''} ${sources.length ? 'Consultez les éléments ci-dessous dans l’ordre de priorité.' : 'Aucun signal disponible pour cette source. Vérifiez la couverture des données.'}`);
    }
    if (intention === 'MAINTENANCE' || intention === 'PRODUCTION') {
      const r = intention === 'MAINTENANCE' ? await this.production.maintenance(scoped) : await this.production.analyser(scoped);
      const machines = r.machines.filter(m => (m.protocole === 'SIMULATEUR') === simulation);
      for (const m of machines) {
        if ('priorite' in m) {
          if (m.priorite === 'URGENTE' || m.priorite === 'A_VERIFIER') ajouter(m.code, m.raisons.map(x => `${x.constat} ${x.verification}`).join(' '), '/production/supervision');
        } else {
          for (const s of m.signaux) if (m.enLigne) ajouter(m.code, `${s.observation} ${s.reference} → ${s.recent} ${s.unite}. ${s.action}`, '/production/supervision');
        }
      }
      if (!sources.length) for (const m of machines.slice(0, 5)) {
        if ('priorite' in m) ajouter(m.code, `Priorité ${m.priorite}. ${m.raisons.map(x => x.constat).join(' ')}`, '/production/supervision');
        else ajouter(m.code, m.statut === 'HISTORIQUE_INSUFFISANT' ? 'Historique insuffisant pour comparer les cadences.'
          : `Cadence ${m.cadenceReference} → ${m.cadenceRecente} pièces/h.`, '/production/supervision');
      }
      return terminer(!machines.length ? 'Aucune machine disponible pour cette source sur le site.' : sources.length && (intention === 'MAINTENANCE')
        ? 'Voici les priorités et constats de maintenance disponibles.' : 'Voici les tendances mesurées. Les causes d’un ralentissement nécessitent une vérification sur le terrain.');
    }
    if (intention === 'QUALITE') {
      if (simulation) return terminer('Les contrôles qualité de la base ne sont pas séparés de façon fiable par source simulée. Consultez la qualité en données ERP.');
      const r = await this.qualite.calculer(scoped, site.id);
      const simulees = new Set((await this.db.query(`SELECT m.code FROM machines m JOIN postes_charge p ON p.id=m.poste_charge_id
        JOIN connexions_machine c ON c.machine_id=m.id WHERE p.site_id=$1 AND c.protocole='SIMULATEUR'`, [site.id])).map((m: any) => m.code));
      const series = r.series.filter(x => x && !simulees.has(x.machine));
      for (const s of series.filter(x => ['DERIVE', 'HORS_TOLERANCE'].includes(x!.niveau)).slice(0, 8)) if (s)
        ajouter(`${s.libelle} · ${s.machine || 'machine non renseignée'}`, `Dernière mesure ${s.dernier} ${s.unite || ''}, tolérance ${s.min}–${s.max}. ${s.action}`, '/qualite/derive');
      return terminer(sources.length ? 'Voici les dérives et dépassements détectés.' : `Aucun signal de dérive détecté parmi ${series.length} série(s) exploitable(s).${r.tronque ? ' Analyse limitée.' : ''}`);
    }
    if (simulation) return terminer('Cette question utilise les stocks ou les OF de l’ERP. Sélectionnez les données ERP réelles pour les consulter.');
    if (intention === 'STOCK') {
      const lignes = await this.db.query(`SELECT reference, designation, stock_disponible, stock_mini, unite_mesure FROM mv_stock_actuel
        WHERE site_id=$1 AND stock_disponible<=stock_mini ORDER BY stock_disponible ASC LIMIT 8`, [site.id]);
      for (const l of lignes) ajouter(l.reference, `${l.designation} · disponible ${l.stock_disponible} ${l.unite_mesure}, minimum ${l.stock_mini}.`, '/stock/alertes');
      return terminer(lignes.length ? 'Voici jusqu’à huit articles au niveau du stock minimum ou en dessous.' : 'Aucun article sous le seuil minimum dans les données de ce site.');
    }
    const lignes = await this.db.query(`SELECT reference, to_char(date_fin_prevue, 'DD/MM/YYYY') AS date_fin_prevue, statut, priorite, date_fin_prevue<CURRENT_DATE AS en_retard
      FROM ordres_fabrication WHERE site_id=$1 AND statut IN ('LANCE','EN_COURS')
      ORDER BY priorite ASC, date_fin_prevue NULLS LAST LIMIT 8`, [site.id]);
    for (const l of lignes) ajouter(l.reference, `${l.statut} · priorité ${l.priorite} · fin prévue ${l.date_fin_prevue || 'non renseignée'}${l.en_retard ? ' · en retard' : ''}.`, '/production/ordres');
    return terminer(lignes.length ? 'Voici les OF actifs classés par priorité, puis par échéance.' : 'Aucun OF actif trouvé sur ce site.');
  }
}

@Controller('copilote')
class CopiloteController {
  constructor(private readonly service: CopiloteService) {}
  @Post('question') question(@CurrentUser() user: JwtUser, @Body() dto: QuestionDto) { return this.service.repondre(user, dto); }
}
@Module({ imports: [AiModule, DeriveQualiteModule, DashboardModule], controllers: [CopiloteController], providers: [CopiloteService] })
export class CopiloteModule {}
