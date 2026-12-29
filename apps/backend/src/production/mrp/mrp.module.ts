import { Module } from '@nestjs/common';
import { MrpCommunService } from './mrp-commun';
import { NomenclaturesMrpController, NomenclaturesMrpService } from './nomenclatures-mrp';

/** Nomenclatures « à la Odoo » (les OF sont dans ordres-fabrication/of.module) */
@Module({
  controllers: [NomenclaturesMrpController],
  providers: [NomenclaturesMrpService, MrpCommunService],
  exports: [MrpCommunService],
})
export class MrpModule {}
