import {
  Controller, Get, Post, Put, Param, Body, Query,
  UseGuards, ParseUUIDPipe, Module, Injectable,
  NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { randomUUID } from 'crypto';
import {
  IsString, IsOptional, IsNumber, IsBoolean, IsIn, Min, MaxLength,
} from 'class-validator';
import { Magasin, TypeMagasin, TYPES_MAGASIN } from '../../database/entities/magasin.entity';
import { Emplacement } from '../../database/entities/site.entity';
import { UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../../auth/decorators/auth.decorators';
import { IsUuid } from '../../common/validators/is-uuid';

// ═══════════════════════════════════════════════════════════════════════════
// Magasins, sous-magasins, emplacements et transferts de stock
// ═══════════════════════════════════════════════════════════════════════════

const ROLES_GESTION = [UserRole.ADMIN, UserRole.GEST_STOCK, UserRole.DIRECTEUR];
const ROLES_TRANSFERT = [UserRole.ADMIN, UserRole.GEST_STOCK, UserRole.RESP_PROD, UserRole.OPERATEUR, UserRole.LOGISTICIEN];

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class CreateMagasinDto {
  @ApiProperty() @IsString() @MaxLength(30) code: string;
  @ApiProperty() @IsString() @MaxLength(100) nom: string;
  @ApiProperty() @IsUuid() siteId: string;
  @ApiProperty({ required: false, description: 'Vide = magasin de premier niveau' }) @IsOptional() @IsUuid() parentId?: string;
  @ApiProperty({ enum: TYPES_MAGASIN }) @IsIn(TYPES_MAGASIN) type: TypeMagasin;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() atelierId?: string;
}

export class UpdateMagasinDto {
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(100) nom?: string;
  @ApiProperty({ required: false, enum: TYPES_MAGASIN }) @IsOptional() @IsIn(TYPES_MAGASIN) type?: TypeMagasin;
  @ApiProperty({ required: false, nullable: true }) @IsOptional() @IsUuid() parentId?: string | null;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() atelierId?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() actif?: boolean;
}

export class CreateEmplacementMagasinDto {
  @ApiProperty() @IsString() @MaxLength(20) code: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(100) description?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) capacite?: number;
}

export class RattacherEmplacementDto {
  @ApiProperty() @IsUuid() magasinId: string;
}

export class TransfertDto {
  @ApiProperty() @IsUuid() articleId: string;
  @ApiProperty() @IsNumber() @Min(0.001) quantite: number;
  @ApiProperty({ required: false }) @IsOptional() @IsUuid() lotId?: string;
  @ApiProperty({ required: false, description: 'Vide = stock non affecté du site source' }) @IsOptional() @IsUuid() emplacementSourceId?: string;
  @ApiProperty({ required: false, description: 'Obligatoire si pas d\'emplacement source' }) @IsOptional() @IsUuid() siteSourceId?: string;
  @ApiProperty() @IsUuid() emplacementDestId: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(500) commentaire?: string;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class MagasinsService {
  constructor(
    @InjectRepository(Magasin) private readonly repo: Repository<Magasin>,
    @InjectRepository(Emplacement) private readonly empRepo: Repository<Emplacement>,
    private readonly dataSource: DataSource,
  ) {}

  /** Liste à plat (l'écran reconstruit l'arbre) avec compteurs incluant les sous-magasins */
  async lister(siteId?: string) {
    const rows = await this.dataSource.query(`
      WITH RECURSIVE arbre AS (
        SELECT id AS racine, id FROM magasins
        UNION ALL
        SELECT a.racine, m.id FROM magasins m JOIN arbre a ON m.parent_id = a.id
      ),
      stock AS (
        SELECT a.racine,
               COUNT(DISTINCT v.article_id) FILTER (WHERE v.stock_physique > 0) AS nb_articles,
               COALESCE(SUM(v.stock_physique) FILTER (WHERE v.stock_physique > 0), 0) AS quantite
        FROM arbre a JOIN v_stock_emplacement v ON v.magasin_id = a.id
        GROUP BY a.racine
      )
      SELECT m.id, m.code, m.nom, m.type, m.site_id, m.parent_id, m.atelier_id, m.actif,
             s.code AS site_code, s.nom AS site_nom, at.nom AS atelier_nom,
             (SELECT COUNT(*) FROM emplacements e WHERE e.magasin_id = m.id)::int AS nb_emplacements,
             COALESCE(st.nb_articles, 0)::int AS nb_articles,
             COALESCE(st.quantite, 0) AS quantite
      FROM magasins m
      JOIN sites s ON s.id = m.site_id
      LEFT JOIN ateliers at ON at.id = m.atelier_id
      LEFT JOIN stock st ON st.racine = m.id
      WHERE ($1::uuid IS NULL OR m.site_id = $1::uuid)
      ORDER BY s.code, m.code
    `, [siteId || null]);
    return rows.map((r: any) => ({
      id: r.id, code: r.code, nom: r.nom, type: r.type, siteId: r.site_id, parentId: r.parent_id,
      atelierId: r.atelier_id, actif: r.actif, siteCode: r.site_code, siteNom: r.site_nom, atelierNom: r.atelier_nom,
      nbEmplacements: r.nb_emplacements, nbArticles: r.nb_articles, quantite: Number(r.quantite),
    }));
  }

  async detail(id: string) {
    const m = await this.repo.findOne({ where: { id }, relations: ['site', 'parent', 'atelier', 'emplacements'] });
    if (!m) throw new NotFoundException('Magasin introuvable');
    m.emplacements?.sort((a, b) => a.code.localeCompare(b.code));
    return m;
  }

  async creer(dto: CreateMagasinDto) {
    if (await this.repo.findOne({ where: { code: dto.code } })) throw new ConflictException(`Le code ${dto.code} existe déjà`);
    if (dto.parentId) {
      const parent = await this.repo.findOne({ where: { id: dto.parentId } });
      if (!parent) throw new NotFoundException('Magasin parent introuvable');
      if (parent.siteId !== dto.siteId) throw new BadRequestException('Un sous-magasin doit être sur le même site que son magasin parent');
    }
    const m = await this.repo.save(this.repo.create(dto));
    return this.detail(m.id);
  }

  async modifier(id: string, dto: UpdateMagasinDto) {
    const m = await this.detail(id);
    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) throw new BadRequestException('Un magasin ne peut pas être son propre parent');
      const parent = await this.repo.findOne({ where: { id: dto.parentId } });
      if (!parent) throw new NotFoundException('Magasin parent introuvable');
      if (parent.siteId !== m.siteId) throw new BadRequestException('Le magasin parent doit être sur le même site');
      const descendants: { id: string }[] = await this.dataSource.query(`
        WITH RECURSIVE d AS (SELECT id FROM magasins WHERE parent_id = $1 UNION ALL SELECT m.id FROM magasins m JOIN d ON m.parent_id = d.id)
        SELECT id FROM d`, [id]);
      if (descendants.some((d) => d.id === dto.parentId)) throw new BadRequestException('Ce déplacement créerait une boucle dans l\'arborescence');
    }
    await this.repo.update(id, dto);
    return this.detail(id);
  }

  /** Stock du magasin et de tous ses sous-magasins, par article, emplacement et lot */
  stock(id: string) {
    return this.dataSource.query(`
      WITH RECURSIVE arbre AS (
        SELECT id FROM magasins WHERE id = $1
        UNION ALL SELECT m.id FROM magasins m JOIN arbre a ON m.parent_id = a.id
      )
      SELECT v.article_id, a.reference, a.designation, a.unite_mesure,
             v.emplacement_id, e.code AS emplacement_code, mg.id AS magasin_id, mg.nom AS magasin_nom,
             v.lot_id, l.numero AS lot_numero, v.stock_physique AS quantite
      FROM v_stock_emplacement v
      JOIN arbre ar ON ar.id = v.magasin_id
      JOIN articles a ON a.id = v.article_id
      JOIN emplacements e ON e.id = v.emplacement_id
      JOIN magasins mg ON mg.id = v.magasin_id
      LEFT JOIN lots l ON l.id = v.lot_id
      WHERE v.stock_physique > 0
      ORDER BY a.reference, e.code
    `, [id]);
  }

  async creerEmplacement(magasinId: string, dto: CreateEmplacementMagasinDto) {
    const m = await this.detail(magasinId);
    if (await this.empRepo.findOne({ where: { siteId: m.siteId, code: dto.code } })) {
      throw new ConflictException(`L'emplacement ${dto.code} existe déjà sur ce site`);
    }
    return this.empRepo.save(this.empRepo.create({
      siteId: m.siteId, magasinId, code: dto.code, zone: m.type, description: dto.description, capacite: dto.capacite,
    }));
  }

  async rattacherEmplacement(empId: string, magasinId: string) {
    const e = await this.empRepo.findOne({ where: { id: empId } });
    if (!e) throw new NotFoundException('Emplacement introuvable');
    const m = await this.detail(magasinId);
    if (m.siteId !== e.siteId) throw new BadRequestException('L\'emplacement et le magasin doivent être sur le même site');
    await this.empRepo.update(empId, { magasinId, zone: m.type });
    return this.empRepo.findOne({ where: { id: empId }, relations: ['magasin'] });
  }

  /** Stock enregistré sans emplacement (à ranger) */
  stockNonAffecte(siteId?: string) {
    return this.dataSource.query(`
      SELECT v.site_id, s.code AS site_code, v.article_id, a.reference, a.designation, a.unite_mesure,
             v.lot_id, l.numero AS lot_numero, SUM(v.stock_physique) AS quantite
      FROM v_stock_emplacement v
      JOIN articles a ON a.id = v.article_id
      JOIN sites s ON s.id = v.site_id
      LEFT JOIN lots l ON l.id = v.lot_id
      WHERE v.emplacement_id IS NULL AND ($1::uuid IS NULL OR v.site_id = $1::uuid)
      GROUP BY v.site_id, s.code, v.article_id, a.reference, a.designation, a.unite_mesure, v.lot_id, l.numero
      HAVING SUM(v.stock_physique) > 0
      ORDER BY s.code, a.reference
    `, [siteId || null]);
  }

  async transferer(dto: TransfertDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const dest = await em.findOne(Emplacement, { where: { id: dto.emplacementDestId } });
      if (!dest) throw new NotFoundException('Emplacement de destination introuvable');

      let siteSource: string;
      if (dto.emplacementSourceId) {
        if (dto.emplacementSourceId === dto.emplacementDestId) throw new BadRequestException('Source et destination identiques');
        const src = await em.findOne(Emplacement, { where: { id: dto.emplacementSourceId } });
        if (!src) throw new NotFoundException('Emplacement source introuvable');
        siteSource = src.siteId;
      } else {
        if (!dto.siteSourceId) throw new BadRequestException('Indiquer l\'emplacement source ou le site (stock non affecté)');
        siteSource = dto.siteSourceId;
      }

      // Stock disponible à la source (verrou transactionnel sur l'article pour éviter deux transferts simultanés)
      await em.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [dto.articleId]);
      const [dispo] = await em.query(`
        SELECT COALESCE(SUM(stock_physique), 0) AS q FROM v_stock_emplacement
        WHERE article_id = $1 AND site_id = $2
          AND emplacement_id IS NOT DISTINCT FROM $3::uuid
          AND ($4::uuid IS NULL OR lot_id = $4::uuid)
      `, [dto.articleId, siteSource, dto.emplacementSourceId || null, dto.lotId || null]);
      if (Number(dispo.q) < dto.quantite) {
        throw new BadRequestException(`Stock insuffisant à la source : ${Number(dispo.q)} disponible(s)`);
      }

      const [art] = await em.query(`SELECT prix_achat_std FROM articles WHERE id = $1`, [dto.articleId]);
      if (!art) throw new NotFoundException('Article introuvable');
      const transfertId = randomUUID();
      const commun = [dto.articleId, dto.lotId || null, dto.quantite, 'TRANSFERT', transfertId, art.prix_achat_std, dto.commentaire || null, userId];

      await em.query(`
        INSERT INTO mouvements_stock (article_id, lot_id, quantite, origine_type, origine_id, prix_unitaire, commentaire, created_by,
                                      site_id, emplacement_id, type_mouvement, sens)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'TRANSFERT_INTERNE', -1),
               ($1, $2, $3, $4, $5, $6, $7, $8, $11, $12, 'TRANSFERT_INTERNE', 1)
      `, [...commun, siteSource, dto.emplacementSourceId || null, dest.siteId, dest.id]);

      return { message: 'Transfert enregistré', transfertId };
    });
  }

  historiqueTransferts(siteId?: string) {
    return this.dataSource.query(`
      SELECT s.origine_id AS transfert_id, s.created_at AS date, a.reference, a.designation, s.quantite,
             l.numero AS lot_numero,
             COALESCE(es.code, 'Non affecté') AS source, ss.code AS site_source,
             ed.code AS destination, sd.code AS site_destination, s.commentaire
      FROM mouvements_stock s
      JOIN mouvements_stock d ON d.origine_id = s.origine_id AND d.origine_type = 'TRANSFERT' AND d.sens = 1
      JOIN articles a ON a.id = s.article_id
      JOIN sites ss ON ss.id = s.site_id
      JOIN sites sd ON sd.id = d.site_id
      LEFT JOIN emplacements es ON es.id = s.emplacement_id
      LEFT JOIN emplacements ed ON ed.id = d.emplacement_id
      LEFT JOIN lots l ON l.id = s.lot_id
      WHERE s.origine_type = 'TRANSFERT' AND s.sens = -1
        AND ($1::uuid IS NULL OR s.site_id = $1::uuid OR d.site_id = $1::uuid)
      ORDER BY s.created_at DESC
      LIMIT 100
    `, [siteId || null]);
  }
}

// ── Controller ───────────────────────────────────────────────────────────────
@ApiTags('stock')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class MagasinsController {
  constructor(private readonly service: MagasinsService) {}

  @Get('magasins')
  @ApiQuery({ name: 'siteId', required: false })
  @ApiOperation({ summary: 'Magasins et sous-magasins (liste à plat avec compteurs)' })
  lister(@Query('siteId') siteId?: string) { return this.service.lister(siteId); }

  @Get('magasins/:id')
  detail(@Param('id', ParseUUIDPipe) id: string) { return this.service.detail(id); }

  @Post('magasins')
  @Roles(...ROLES_GESTION)
  creer(@Body() dto: CreateMagasinDto) { return this.service.creer(dto); }

  @Put('magasins/:id')
  @Roles(...ROLES_GESTION)
  modifier(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMagasinDto) { return this.service.modifier(id, dto); }

  @Get('magasins/:id/stock')
  @ApiOperation({ summary: 'Stock du magasin et de ses sous-magasins' })
  stock(@Param('id', ParseUUIDPipe) id: string) { return this.service.stock(id); }

  @Post('magasins/:id/emplacements')
  @Roles(...ROLES_GESTION)
  creerEmplacement(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateEmplacementMagasinDto) {
    return this.service.creerEmplacement(id, dto);
  }

  @Put('emplacements/:id/magasin')
  @Roles(...ROLES_GESTION)
  rattacher(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RattacherEmplacementDto) {
    return this.service.rattacherEmplacement(id, dto.magasinId);
  }

  @Get('stock/non-affecte')
  @ApiQuery({ name: 'siteId', required: false })
  @ApiOperation({ summary: 'Stock enregistré sans emplacement (à ranger)' })
  nonAffecte(@Query('siteId') siteId?: string) { return this.service.stockNonAffecte(siteId); }

  @Post('transferts')
  @Roles(...ROLES_TRANSFERT)
  @ApiOperation({ summary: 'Transférer du stock entre emplacements, magasins ou sites' })
  transferer(@Body() dto: TransfertDto, @CurrentUser() user: JwtUser) { return this.service.transferer(dto, user.id); }

  @Get('transferts')
  @ApiQuery({ name: 'siteId', required: false })
  historique(@Query('siteId') siteId?: string) { return this.service.historiqueTransferts(siteId); }
}

@Module({
  imports: [TypeOrmModule.forFeature([Magasin, Emplacement])],
  controllers: [MagasinsController],
  providers: [MagasinsService],
})
export class MagasinsModule {}
