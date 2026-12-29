import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';
import { ProductionInsightsService } from './production-insights.service';
import { scenarioProduction } from './production-insights';
import { analyserMaintenance } from './maintenance-insights';

// Le garde JWT global protège ce rapport en lecture seule.
@Controller('ai/production-insights')
export class ProductionInsightsController {
  constructor(private readonly insights: ProductionInsightsService) {}

  @Get()
  analyser(@CurrentUser() user: JwtUser) { return this.insights.analyser(user); }

  @Get('maintenance')
  maintenance(@CurrentUser() user: JwtUser) { return this.insights.maintenance(user); }

  @Get('maintenance/scenario')
  async scenarioMaintenance(@Query('type') type: string, @Query('machineId') machineId: string, @CurrentUser() user: JwtUser) {
    if (type !== 'NORMAL' && type !== 'DEFAUTS' && type !== 'ALARME') throw new BadRequestException('Scénario inconnu');
    const machine = await this.insights.machinePourScenario(user, machineId);
    const mesures = { defauts7j: type === 'DEFAUTS' ? 5 : 0, defautsPrecedents: 0, minutesObservation: 14 * 1440,
      echeancesDepassees: 0, interventionEnCours: false, alarmeActive: type === 'ALARME', enLigne: true };
    return { machine, type, donneesSimulees: true, mesures, ...analyserMaintenance(mesures) };
  }

  @Get('scenario')
  async scenario(@Query('type') type: string, @Query('machineId') machineId: string, @CurrentUser() user: JwtUser) {
    if (type !== 'NORMAL' && type !== 'CADENCE' && type !== 'REBUT') throw new BadRequestException('Scénario inconnu');
    const machine = await this.insights.machinePourScenario(user, machineId);
    return { type, machine, donneesSimulees: true, resteFictif: 250,
      analyse: scenarioProduction(type, new Date(), machine.cadenceNominale) };
  }
}
