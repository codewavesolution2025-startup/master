import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, Put, UseGuards } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { JwtAuthGuard, RolesGuard } from '../auth/guards/auth.guard';
import { Roles } from '../auth/decorators/auth.decorators';
import { UserRole } from '../database/entities/enums';
import { IdPgPipe } from '../common/validators/is-uuid';

export const MODULES_PILOTE = ['Référentiels', 'Stocks', 'Achats', 'Production', 'Qualité', 'Ventes et expéditions', 'RH', 'Reporting', 'IA et supervision'];
export const INDICATEURS_PILOTE = [
  { cle: 'temps_fabrication', label: 'Temps moyen de fabrication', unite: 'h/OF', sens: 'baisse' },
  { cle: 'cout_mo', label: 'Coût moyen de main-d’œuvre', unite: 'TND/OF', sens: 'baisse' },
  { cle: 'retards', label: 'OF en retard', unite: '%', sens: 'baisse' },
  { cle: 'rebuts', label: 'Taux de rebut', unite: '%', sens: 'baisse' },
  { cle: 'ruptures', label: 'Ruptures de stock', unite: 'nombre', sens: 'baisse' },
  { cle: 'delai_achat', label: 'Délai moyen d’approvisionnement', unite: 'jours', sens: 'baisse' },
  { cle: 'usage_ia', label: 'Recommandations IA suivies', unite: 'nombre', sens: 'hausse' },
] as const;
const ETATS = ['A_FAIRE', 'EN_COURS', 'INSTALLE', 'EN_PRODUCTION'];

class MesureDto {
  @IsIn(INDICATEURS_PILOTE.map(i => i.cle)) cle: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1e12) avant?: number | null;
  @IsOptional() @IsNumber() @Min(0) @Max(1e12) apres?: number | null;
}

class SuiviPiloteDto {
  @IsInt() @Min(0) version: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) avancement?: number | null;
  @IsObject() modules: Record<string, string>;
  @IsArray() @ValidateNested({ each: true }) @Type(() => MesureDto) mesures: MesureDto[];
  @IsString() @MaxLength(200) periode_avant: string;
  @IsString() @MaxLength(200) periode_apres: string;
  @IsString() @MaxLength(1000) source_mesures: string;
  @IsIn(['INCONNU', 'ACCORDE', 'REFUSE']) accord_diffusion: string;
}

@Injectable()
export class SuiviPiloteService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async lire(id: string) {
    const [client] = await this.db.query('SELECT id FROM deploiements_clients WHERE id=$1', [id]);
    if (!client) throw new NotFoundException('Client introuvable');
    const [suivi] = await this.db.query('SELECT * FROM suivi_pilotes_clients WHERE deploiement_id=$1', [id]);
    return { suivi: suivi || null, catalogue: { modules: MODULES_PILOTE, indicateurs: INDICATEURS_PILOTE, etats: ETATS } };
  }

  async enregistrer(id: string, dto: SuiviPiloteDto) {
    if (Object.entries(dto.modules).some(([m, e]) => !MODULES_PILOTE.includes(m) || !ETATS.includes(e)) ||
      dto.mesures.length > INDICATEURS_PILOTE.length || new Set(dto.mesures.map(m => m.cle)).size !== dto.mesures.length) {
      throw new BadRequestException('Modules ou indicateurs invalides');
    }
    if (dto.mesures.some(m => INDICATEURS_PILOTE.find(i => i.cle === m.cle)?.unite === '%' &&
      ((m.avant != null && m.avant > 100) || (m.apres != null && m.apres > 100)))) {
      throw new BadRequestException('Un pourcentage doit être compris entre 0 et 100');
    }
    if (dto.mesures.some(m => m.avant != null && m.apres != null) &&
      (!dto.periode_avant.trim() || !dto.periode_apres.trim() || !dto.source_mesures.trim())) {
      throw new BadRequestException('Renseignez les deux périodes et la source des mesures comparées');
    }
    const [client] = await this.db.query('SELECT id FROM deploiements_clients WHERE id=$1', [id]);
    if (!client) throw new NotFoundException('Client introuvable');
    const params = [id, dto.avancement ?? null, JSON.stringify(dto.modules), JSON.stringify(dto.mesures),
      dto.periode_avant, dto.periode_apres, dto.source_mesures, dto.accord_diffusion];
    const rows = dto.version === 0 ? await this.db.query(`INSERT INTO suivi_pilotes_clients
      (deploiement_id,avancement,modules,mesures,periode_avant,periode_apres,source_mesures,accord_diffusion)
      VALUES ($1,$2,$3::jsonb,$4::jsonb,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING *`, params) :
      await this.db.query(`WITH maj AS (UPDATE suivi_pilotes_clients SET avancement=$2, modules=$3::jsonb, mesures=$4::jsonb,
        periode_avant=$5, periode_apres=$6, source_mesures=$7, accord_diffusion=$8, version=version+1, updated_at=now()
        WHERE deploiement_id=$1 AND version=$9 RETURNING *) SELECT * FROM maj`, [...params, dto.version]);
    if (!rows.length) throw new ConflictException('Le suivi a changé. Rechargez-le avant de modifier.');
    return rows[0];
  }
}

@Controller('admin/deploiements')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.DIRECTEUR)
export class SuiviPiloteController {
  constructor(private readonly svc: SuiviPiloteService) {}
  @Get(':id/pilote') lire(@Param('id', IdPgPipe) id: string) { return this.svc.lire(id); }
  @Put(':id/pilote') @Roles(UserRole.ADMIN)
  enregistrer(@Param('id', IdPgPipe) id: string, @Body() dto: SuiviPiloteDto) { return this.svc.enregistrer(id, dto); }
}
