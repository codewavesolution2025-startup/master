import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { DashboardService } from './dashboard.service';
import { IntelligenceDashboardService } from './intelligence-dashboard.service';
import { CurrentUser, JwtUser } from '../auth/decorators/auth.decorators';

@Controller('dashboard')
export class DashboardController {
  constructor(private readonly svc: DashboardService, private readonly intelligence: IntelligenceDashboardService) {}

  @Get('intelligence/demo')
  demoIntelligence() { return this.intelligence.demo(); }

  @Get('intelligence')
  intelligenceLive(@CurrentUser() user: JwtUser, @Query('siteId') siteId?: string, @Query('simulation') simulation?: string) {
    return this.intelligence.calculer(user, siteId, simulation === 'true');
  }

  @UseGuards(AuthGuard('jwt'))
  @Get('live')
  getLiveKpis() { return this.svc.getLiveKpis(); }

  @UseGuards(AuthGuard('jwt'))
  @Get('stock-chart')
  getStockChart() { return this.svc.getStockChart(); }

  @UseGuards(AuthGuard('jwt'))
  @Get('production-chart')
  getProductionChart() { return this.svc.getProductionChart(); }

  @UseGuards(AuthGuard('jwt'))
  @Get('qualite-chart')
  getQualiteChart() { return this.svc.getQualiteChart(); }

  @UseGuards(AuthGuard('jwt'))
  @Get('predictions')
  getPredictions() { return this.svc.getPredictions(); }
}
