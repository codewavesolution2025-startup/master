import {
  Controller, Get, Post, Put, Param, Body, Query,
  UseGuards, ParseUUIDPipe, Module, Injectable,
  NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import {
  IsString, IsOptional, IsNumber, IsBoolean, IsIn, IsDateString, Min, MaxLength,
} from 'class-validator';
import { Atelier, TypeMachine, Machine, EtatRessource } from '../../database/entities/ressource.entity';
import { PosteCharge } from '../../database/entities/production.entity';
import { UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles } from '../../auth/decorators/auth.decorators';
import { IsUuid } from '../../common/validators/is-uuid';

// ═══════════════════════════════════════════════════════════════════════════
// Ressources industrielles : Site → Atelier → Poste de charge → Machine
// ═══════════════════════════════════════════════════════════════════════════

const ETATS: EtatRessource[] = ['DISPONIBLE', 'EN_PANNE', 'MAINTENANCE', 'HORS_SERVICE'];
const ROLES_ECRITURE = [UserRole.ADMIN, UserRole.RESP_PROD, UserRole.DIRECTEUR];

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class CreateAtelierDto {
  @ApiProperty() @IsString() @MaxLength(20) code: string;
  @ApiProperty() @IsString() @MaxLength(100) nom: string;
  @ApiProperty() @IsUuid() siteId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(30) type?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() responsableId?: string;
}

export class UpdateAtelierDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(100) nom?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(30) type?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() responsableId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() actif?: boolean;
}

export class RattacherPosteDto {
  @ApiProperty() @IsUuid() posteChargeId: string;
}

export class CreateTypeMachineDto {
  @ApiProperty() @IsString() @MaxLength(20) code: string;
  @ApiProperty() @IsString() @MaxLength(80) libelle: string;
}

export class CreateMachineDto {
  @ApiProperty() @IsString() @MaxLength(20) code: string;
  @ApiProperty() @IsString() @MaxLength(100) nom: string;
  @ApiProperty() @IsUuid() typeMachineId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() posteChargeId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) marque?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) modele?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) numSerie?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateMiseService?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) coutHoraire?: number;
}

export class UpdateMachineDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(100) nom?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() typeMachineId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() posteChargeId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) marque?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) modele?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(50) numSerie?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsDateString() dateMiseService?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) coutHoraire?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() actif?: boolean;
}

export class ChangerEtatDto {
  @ApiProperty({ enum: ETATS }) @IsIn(ETATS) etat: EtatRessource;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class RessourcesService {
  constructor(
    @InjectRepository(Atelier) private readonly atelierRepo: Repository<Atelier>,
    @InjectRepository(TypeMachine) private readonly typeRepo: Repository<TypeMachine>,
    @InjectRepository(Machine) private readonly machineRepo: Repository<Machine>,
    @InjectRepository(PosteCharge) private readonly posteRepo: Repository<PosteCharge>,
    private readonly dataSource: DataSource,
  ) {}

  // ── Ateliers ───────────────────────────────────────────────────────────────
  async listerAteliers(siteId?: string) {
    const ateliers = await this.atelierRepo.find({
      where: siteId ? { siteId } : {},
      relations: ['site', 'postes', 'postes.machines'],
      order: { code: 'ASC' },
    });
    return ateliers.map((a) => ({
      ...a,
      nbPostes: a.postes?.length || 0,
      nbMachines: (a.postes || []).reduce((n, p) => n + (p.machines?.length || 0), 0),
    }));
  }

  async creerAtelier(dto: CreateAtelierDto) {
    if (await this.atelierRepo.findOne({ where: { code: dto.code } })) {
      throw new ConflictException(`Le code atelier ${dto.code} existe déjà`);
    }
    return this.atelierRepo.save(this.atelierRepo.create(dto));
  }

  async modifierAtelier(id: string, dto: UpdateAtelierDto) {
    await this.trouverAtelier(id);
    await this.atelierRepo.update(id, dto);
    return this.trouverAtelier(id);
  }

  async rattacherPoste(atelierId: string, posteChargeId: string) {
    const atelier = await this.trouverAtelier(atelierId);
    const poste = await this.posteRepo.findOne({ where: { id: posteChargeId } });
    if (!poste) throw new NotFoundException('Poste de charge introuvable');
    if (poste.siteId !== atelier.siteId) {
      throw new BadRequestException('Le poste et l\'atelier doivent appartenir au même site');
    }
    await this.posteRepo.update(posteChargeId, { atelierId });
    return this.posteRepo.findOne({ where: { id: posteChargeId }, relations: ['atelier'] });
  }

  private async trouverAtelier(id: string) {
    const a = await this.atelierRepo.findOne({ where: { id }, relations: ['site'] });
    if (!a) throw new NotFoundException(`Atelier ${id} introuvable`);
    return a;
  }

  // ── Types de machine ───────────────────────────────────────────────────────
  listerTypes() {
    return this.typeRepo.find({ order: { libelle: 'ASC' } });
  }

  async creerType(dto: CreateTypeMachineDto) {
    if (await this.typeRepo.findOne({ where: { code: dto.code } })) {
      throw new ConflictException(`Le type ${dto.code} existe déjà`);
    }
    return this.typeRepo.save(this.typeRepo.create(dto));
  }

  // ── Machines ───────────────────────────────────────────────────────────────
  listerMachines(f: { atelierId?: string; posteChargeId?: string; etat?: string }) {
    const qb = this.machineRepo.createQueryBuilder('m')
      .leftJoinAndSelect('m.typeMachine', 'type')
      .leftJoinAndSelect('m.posteCharge', 'poste')
      .leftJoinAndSelect('poste.atelier', 'atelier')
      .orderBy('m.code', 'ASC');
    if (f.atelierId) qb.andWhere('poste.atelier_id = :atelierId', { atelierId: f.atelierId });
    if (f.posteChargeId) qb.andWhere('m.poste_charge_id = :posteChargeId', { posteChargeId: f.posteChargeId });
    if (f.etat) qb.andWhere('m.etat = :etat', { etat: f.etat });
    return qb.getMany();
  }

  async creerMachine(dto: CreateMachineDto) {
    if (await this.machineRepo.findOne({ where: { code: dto.code } })) {
      throw new ConflictException(`Le code machine ${dto.code} existe déjà`);
    }
    const m = await this.machineRepo.save(this.machineRepo.create({
      ...dto,
      dateMiseService: dto.dateMiseService ? new Date(dto.dateMiseService) : undefined,
    }));
    return this.trouverMachine(m.id);
  }

  async modifierMachine(id: string, dto: UpdateMachineDto) {
    await this.trouverMachine(id);
    const { dateMiseService, ...reste } = dto;
    await this.machineRepo.update(id, {
      ...reste,
      ...(dateMiseService ? { dateMiseService: new Date(dateMiseService) } : {}),
    });
    return this.trouverMachine(id);
  }

  async changerEtat(id: string, etat: EtatRessource) {
    await this.trouverMachine(id);
    await this.machineRepo.update(id, { etat });
    return this.trouverMachine(id);
  }

  private async trouverMachine(id: string) {
    const m = await this.machineRepo.findOne({ where: { id }, relations: ['typeMachine', 'posteCharge', 'posteCharge.atelier'] });
    if (!m) throw new NotFoundException(`Machine ${id} introuvable`);
    return m;
  }

  // ── Synthèse ───────────────────────────────────────────────────────────────
  async synthese() {
    const [r] = await this.dataSource.query(`
      SELECT
        (SELECT count(*) FROM ateliers WHERE actif)::int                              AS ateliers,
        (SELECT count(*) FROM postes_charge WHERE actif)::int                         AS postes,
        (SELECT count(*) FROM postes_charge WHERE actif AND atelier_id IS NULL)::int  AS postes_sans_atelier,
        (SELECT count(*) FROM machines WHERE actif)::int                              AS machines,
        (SELECT count(*) FROM machines WHERE actif AND etat = 'DISPONIBLE')::int      AS disponibles,
        (SELECT count(*) FROM machines WHERE actif AND etat = 'EN_PANNE')::int        AS en_panne,
        (SELECT count(*) FROM machines WHERE actif AND etat = 'MAINTENANCE')::int     AS en_maintenance
    `);
    return {
      ateliers: r.ateliers, postes: r.postes, postesSansAtelier: r.postes_sans_atelier,
      machines: r.machines, disponibles: r.disponibles, enPanne: r.en_panne, enMaintenance: r.en_maintenance,
    };
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('ressources')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class RessourcesController {
  constructor(private readonly service: RessourcesService) {}

  @Get('ressources/synthese')
  @ApiOperation({ summary: 'Compteurs ateliers, postes et machines' })
  synthese() { return this.service.synthese(); }

  @Get('ateliers')
  @ApiQuery({ name: 'siteId', required: false })
  @ApiOperation({ summary: 'Ateliers avec leurs postes et machines' })
  listerAteliers(@Query('siteId') siteId?: string) { return this.service.listerAteliers(siteId); }

  @Post('ateliers')
  @Roles(...ROLES_ECRITURE)
  creerAtelier(@Body() dto: CreateAtelierDto) { return this.service.creerAtelier(dto); }

  @Put('ateliers/:id')
  @Roles(...ROLES_ECRITURE)
  modifierAtelier(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAtelierDto) {
    return this.service.modifierAtelier(id, dto);
  }

  @Post('ateliers/:id/postes')
  @Roles(...ROLES_ECRITURE)
  @ApiOperation({ summary: 'Rattacher un poste de charge à l\'atelier' })
  rattacherPoste(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RattacherPosteDto) {
    return this.service.rattacherPoste(id, dto.posteChargeId);
  }

  @Get('types-machine')
  listerTypes() { return this.service.listerTypes(); }

  @Post('types-machine')
  @Roles(...ROLES_ECRITURE)
  creerType(@Body() dto: CreateTypeMachineDto) { return this.service.creerType(dto); }

  @Get('machines')
  @ApiQuery({ name: 'atelierId', required: false })
  @ApiQuery({ name: 'posteChargeId', required: false })
  @ApiQuery({ name: 'etat', required: false, enum: ETATS })
  listerMachines(
    @Query('atelierId') atelierId?: string,
    @Query('posteChargeId') posteChargeId?: string,
    @Query('etat') etat?: string,
  ) { return this.service.listerMachines({ atelierId, posteChargeId, etat }); }

  @Post('machines')
  @Roles(...ROLES_ECRITURE)
  creerMachine(@Body() dto: CreateMachineDto) { return this.service.creerMachine(dto); }

  @Put('machines/:id')
  @Roles(...ROLES_ECRITURE)
  modifierMachine(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMachineDto) {
    return this.service.modifierMachine(id, dto);
  }

  @Put('machines/:id/etat')
  @Roles(...ROLES_ECRITURE, UserRole.OPERATEUR)
  @ApiOperation({ summary: 'Changer l\'état d\'une machine (disponible, en panne, maintenance, hors service)' })
  changerEtat(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangerEtatDto) {
    return this.service.changerEtat(id, dto.etat);
  }
}

// ── Module ───────────────────────────────────────────────────────────────────
@Module({
  imports: [TypeOrmModule.forFeature([Atelier, TypeMachine, Machine, PosteCharge])],
  controllers: [RessourcesController],
  providers: [RessourcesService],
})
export class RessourcesModule {}
