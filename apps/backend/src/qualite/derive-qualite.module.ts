import { Controller, ForbiddenException, Get, Injectable, Module, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { IdPgPipe } from '../common/validators/is-uuid';
import { UserRole } from '../database/entities/enums';
import { analyserDerive, SerieQualite } from './derive-qualite';

@Injectable()
export class DeriveQualiteService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async calculer(user: JwtUser, siteId: string) {
    if (user.role !== UserRole.ADMIN && (!user.siteId || user.siteId !== siteId)) throw new ForbiddenException('Site non autorisé');
    const lignes = await this.db.query(`WITH mesures AS (
      SELECT c.id AS controle_id, c.date_controle, k.id AS critere_id, k.libelle, k.unite,
        k.valeur_nominale, k.tolerance_moins, k.tolerance_plus, m.valeur_mesuree,
        mach.id AS machine_id, mach.code AS machine, COALESCE(f.reference, l.numero) AS reference,
        row_number() OVER (PARTITION BY k.id, mach.id ORDER BY c.date_controle DESC, c.id DESC) AS rang
      FROM controles_reception c JOIN plans_controle p ON p.id=c.plan_id
      JOIN criteres_controle k ON k.plan_id=p.id
      JOIN LATERAL (SELECT min(valeur_mesuree) AS valeur_mesuree FROM mesures_controle
        WHERE controle_id=c.id AND critere_id=k.id AND valeur_mesuree IS NOT NULL HAVING count(*)=1) m ON true
      LEFT JOIN ordres_fabrication f ON f.id=c.of_id LEFT JOIN lots l ON l.id=c.lot_id
      LEFT JOIN of_operations op ON op.id=c.of_operation_id LEFT JOIN machines mach ON mach.id=op.machine_id
      WHERE COALESCE(f.site_id,l.site_id)=$1 AND c.resultat IN ('OK','NOK')
        AND k.valeur_nominale IS NOT NULL AND k.tolerance_moins IS NOT NULL AND k.tolerance_plus IS NOT NULL
    ) SELECT * FROM mesures WHERE rang<=20 ORDER BY critere_id, machine_id NULLS FIRST, date_controle, controle_id LIMIT 5001`, [siteId]);
    const groupes = new Map<string, SerieQualite>();
    for (const l of lignes.slice(0, 5000)) {
      const cle = `${l.critere_id}:${l.machine_id || ''}`;
      if (!groupes.has(cle)) groupes.set(cle, { critereId: l.critere_id, libelle: l.libelle, unite: l.unite,
        nominal: Number(l.valeur_nominale), toleranceMoins: Number(l.tolerance_moins), tolerancePlus: Number(l.tolerance_plus),
        machine: l.machine || null, points: [] });
      groupes.get(cle)!.points.push({ controleId: l.controle_id, date: new Date(l.date_controle).toISOString(),
        valeur: Number(l.valeur_mesuree), reference: l.reference });
    }
    return { series: [...groupes.values()].map(analyserDerive).filter(Boolean), tronque: lignes.length > 5000, simule: false };
  }

  demo() {
    const points = [10.01, 10.02, 10.04, 10.05, 10.07, 10.08].map((valeur, i) => ({
      controleId: `demo-${i}`, date: new Date(Date.UTC(2026, 0, i + 1)).toISOString(), valeur, reference: `OF-DEMO-${i + 1}` }));
    return { simule: true, tronque: false, series: [analyserDerive({ critereId: 'demo', libelle: 'Diamètre extérieur',
      unite: 'mm', nominal: 10, toleranceMoins: 0.1, tolerancePlus: 0.1, machine: 'DEMO-ROBOT-01', points })] };
  }
}

@Controller('qualite/derive')
class DeriveQualiteController {
  constructor(private readonly service: DeriveQualiteService) {}
  @Get('demo') demo() { return this.service.demo(); }
  @Get() calculer(@CurrentUser() user: JwtUser, @Query('siteId', IdPgPipe) siteId: string) { return this.service.calculer(user, siteId); }
}
@Module({ controllers: [DeriveQualiteController], providers: [DeriveQualiteService], exports: [DeriveQualiteService] })
export class DeriveQualiteModule {}
