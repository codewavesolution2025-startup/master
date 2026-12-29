import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AiController } from './ai.controller';
import { AiReportController } from './ai.report.controller';
import { ProductionInsightsService } from './production-insights.service';
import { ProductionInsightsController } from './production-insights.controller';
import { DemandesAchatModule } from '../achats/demandes/demandes-achat.module';
import { OrdresFabricationModule } from '../production/ordres-fabrication/of.module';

@Module({
  imports: [TypeOrmModule.forFeature([]), DemandesAchatModule, OrdresFabricationModule],
  controllers: [AiController, AiReportController, ProductionInsightsController],
  providers: [ProductionInsightsService],
  exports: [ProductionInsightsService],
})
export class AiModule {}
