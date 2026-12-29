import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { AiModule } from '../ai/ai.module';
import { DeriveQualiteModule } from '../qualite/derive-qualite.module';
import { IntelligenceDashboardService } from './intelligence-dashboard.service';

@Module({
  imports: [TypeOrmModule.forFeature([]), AiModule, DeriveQualiteModule],
  controllers: [DashboardController],
  providers: [DashboardService, IntelligenceDashboardService],
  exports: [IntelligenceDashboardService],
})
export class DashboardModule {}
