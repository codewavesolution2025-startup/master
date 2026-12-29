import {
  Controller, Get, Post, Put, Delete, Param, Body,
  UseGuards, Query, ParseUUIDPipe, HttpCode, HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere, DataSource, EntityManager } from 'typeorm';
import {
  IsString, IsOptional, IsEnum, IsNumber, IsBoolean, Min, Max,
  IsArray, ArrayMinSize, ArrayMaxSize, Matches, MaxLength, IsInt,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { Article } from '../../database/entities/article.entity';
import { FamilleArticle, Couleur } from '../../database/entities/article.entity';
import { IsUuid, UUID_PG_REGEX, IdPgPipe } from '../../common/validators/is-uuid';
import { ArticleType, NiveauControle } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, CurrentUser, JwtUser } from '../../auth/decorators/auth.decorators';
import { UserRole } from '../../database/entities/enums';

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class CreateFamilleArticleDto {
  @ApiProperty({ example: 'MAT-BRU' })
  @IsString()
  code: string;

  @ApiProperty({ example: 'Matières brutes' })
  @IsString()
  nom: string;

  @ApiProperty({ enum: ArticleType })
  @IsEnum(ArticleType)
  type: ArticleType;
}

export class CreateArticleDto {
  @ApiProperty({ example: 'MP-ACIER-001' })
  @IsString()
  reference: string;

  @ApiProperty({ example: 'Acier inoxydable 304' })
  @IsString()
  designation: string;

  @ApiProperty({ required: false })
  @IsOptional() @IsString()
  designationLongue?: string;

  @ApiProperty({ enum: ArticleType })
  @IsEnum(ArticleType)
  type: ArticleType;

  @ApiProperty({ required: false })
  @IsOptional() @IsString()
  familleId?: string;

  @ApiProperty({ example: 'kg' })
  @IsString()
  uniteMesure: string;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional() @IsNumber() @Min(0)
  stockMini?: number;

  @ApiProperty({ required: false })
  @IsOptional() @IsNumber() @Min(0)
  stockMaxi?: number;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional() @IsNumber() @Min(0)
  stockSecurite?: number;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional() @IsNumber() @Min(0)
  delaiReapproJours?: number;

  @ApiProperty({ required: false, default: 1 })
  @IsOptional() @IsNumber() @Min(0)
  lotMinCommande?: number;

  @ApiProperty({ required: false, default: 0 })
  @IsOptional() @IsNumber() @Min(0)
  prixAchatStd?: number;

  @ApiProperty({ required: false, default: 0, description: 'Prix de vente HT de base' })
  @IsOptional() @IsNumber() @Min(0)
  prixVente?: number;

  @ApiProperty({ required: false, default: 20, description: 'Taux de TVA (%)' })
  @IsOptional() @IsNumber() @Min(0) @Max(100)
  tauxTva?: number;

  @ApiProperty({ required: false, default: false })
  @IsOptional() @IsBoolean()
  gestionParLot?: boolean;

  @ApiProperty({ required: false })
  @IsOptional() @IsNumber() @Min(1)
  dureeVieJours?: number;

  @ApiProperty({ required: false })
  @IsOptional() @IsNumber() @Min(0)
  poidsUnitaireKg?: number;

  @ApiProperty({ required: false, default: 5 })
  @IsOptional() @IsNumber()
  toleranceReception?: number;

  @ApiProperty({ enum: NiveauControle, required: false })
  @IsOptional() @IsEnum(NiveauControle)
  niveauControle?: NiveauControle;

  @ApiProperty({ required: false })
  @IsOptional() @IsString()
  fournisseurPrincId?: string;

  @ApiProperty({ required: false, description: 'Peut être vendu (défaut : produit fini)' })
  @IsOptional() @IsBoolean()
  vendable?: boolean;

  @ApiProperty({ required: false, description: 'Peut être acheté (défaut : matière, emballage, consommable)' })
  @IsOptional() @IsBoolean()
  achetable?: boolean;

  @ApiProperty({ required: false, description: 'Fabriqué par OF (défaut : produit fini, semi-fini)' })
  @IsOptional() @IsBoolean()
  fabrique?: boolean;

  @ApiProperty({ required: false, nullable: true, description: 'Couleur (plasturgie)' })
  @IsOptional() @IsUuid()
  couleurId?: string | null;
}

export class UpdateArticleDto extends CreateArticleDto {}

export class CreerVariantesDto {
  @ApiProperty({ type: [String], description: 'Couleurs à créer en variantes du modèle' })
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsUuid({ each: true })
  couleurIds: string[];
}

export class CouleurDto {
  @ApiProperty({ example: 'ROUGE' }) @IsString() @MaxLength(20) @Matches(/^[A-Z0-9_-]+$/, { message: 'Code : majuscules, chiffres, _ ou -' })
  code: string;
  @ApiProperty({ example: 'Rouge' }) @IsString() @MaxLength(60) libelle: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(20) codeRal?: string | null;
  @ApiProperty({ example: '#C1121C' }) @Matches(/^#[0-9A-Fa-f]{6}$/, { message: 'Couleur : #RRGGBB' }) hex: string;
  @ApiProperty({ description: '1 = naturel/clair … 9 = noir' }) @IsInt() @Min(1) @Max(9) clarte: number;
  @ApiProperty({ required: false, nullable: true }) @IsOptional() @IsUuid() masterbatchId?: string | null;
  @ApiProperty({ required: false, description: '% de la matière à colorer' }) @IsOptional() @IsNumber() @Min(0) @Max(100) dosagePct?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() actif?: boolean;
}

const LIBELLE_TYPE: Record<string, string> = {
  MP: 'Matière première', SF: 'Semi-fini', PF: 'Produit fini', EMBALLAGE: 'Emballage', CONSOMMABLE: 'Consommable',
};

// ── Service ───────────────────────────────────────────────────────────────────
@Injectable()
export class ArticlesService {
  constructor(
    @InjectRepository(Article) private readonly repo: Repository<Article>,
    @InjectRepository(FamilleArticle) private readonly familleRepo: Repository<FamilleArticle>,
    private readonly dataSource: DataSource,
  ) {}

  // ── Familles ────────────────────────────────────────────────────────────────
  findAllFamilles() {
    return this.familleRepo.find({ order: { code: 'ASC' } });
  }

  async createFamille(dto: CreateFamilleArticleDto) {
    const exists = await this.familleRepo.findOne({ where: { code: dto.code } });
    if (exists) throw new ConflictException(`Famille ${dto.code} existe déjà`);
    return this.familleRepo.save(this.familleRepo.create(dto));
  }

  // ── Articles ────────────────────────────────────────────────────────────────
  async findAll(filters: {
    type?: string;
    familleId?: string;
    actif?: boolean;
    search?: string;
    page?: number;
    limit?: number;
    vendable?: boolean;
    achetable?: boolean;
    fabrique?: boolean;
    couleurId?: string;
    modeleId?: string;
    /** Exclure les modèles qui ont des variantes (on vend / fabrique une couleur précise) */
    exclureModeles?: boolean;
  }) {
    const { type, familleId, actif, search } = filters;
    const page = Number(filters.page) || 1;
    const limit = Math.min(500, Number(filters.limit) || 20);

    const qb = this.repo.createQueryBuilder('a')
      .leftJoinAndSelect('a.famille', 'famille')
      .leftJoinAndSelect('a.couleur', 'couleur')
      .leftJoinAndSelect('a.modele', 'modele')
      .where('1=1');

    // type : un seul (PF) ou plusieurs séparés par des virgules (PF,SF)
    if (type) qb.andWhere('a.type::text IN (:...types)', { types: String(type).split(',').map((t) => t.trim()).filter(Boolean) });
    if (familleId) qb.andWhere('a.famille_id = :familleId', { familleId });
    if (actif !== undefined) qb.andWhere('a.actif = :actif', { actif });
    if (filters.vendable !== undefined) qb.andWhere('a.vendable = :vendable', { vendable: filters.vendable });
    if (filters.achetable !== undefined) qb.andWhere('a.achetable = :achetable', { achetable: filters.achetable });
    if (filters.fabrique !== undefined) qb.andWhere('a.fabrique = :fabrique', { fabrique: filters.fabrique });
    if (filters.couleurId && UUID_PG_REGEX.test(filters.couleurId)) qb.andWhere('a.couleur_id = :couleurId', { couleurId: filters.couleurId });
    if (filters.modeleId && UUID_PG_REGEX.test(filters.modeleId)) qb.andWhere('a.modele_id = :modeleId', { modeleId: filters.modeleId });
    if (filters.exclureModeles) qb.andWhere('NOT EXISTS (SELECT 1 FROM articles v WHERE v.modele_id = a.id)');
    if (search) {
      qb.andWhere(
        '(a.reference ILIKE :s OR a.designation ILIKE :s OR couleur.libelle ILIKE :s)',
        { s: `%${search}%` },
      );
    }

    const [data, total] = await qb
      .orderBy('a.reference', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    const nb = await this.nbVariantes(data.map((a) => a.id));
    return {
      data: data.map((a) => ({ ...a, nbVariantes: nb.get(a.id) ?? 0, libelleType: LIBELLE_TYPE[a.type] ?? a.type })),
      total, page, limit, pages: Math.ceil(total / limit),
    };
  }

  private async nbVariantes(ids: string[]) {
    if (!ids.length) return new Map<string, number>();
    const r: any[] = await this.dataSource.query(
      'SELECT modele_id, count(*)::int AS n FROM articles WHERE modele_id = ANY($1::uuid[]) GROUP BY modele_id', [ids]);
    return new Map(r.map((x) => [x.modele_id, x.n]));
  }

  async findOne(id: string) {
    const article = await this.repo.findOne({
      where: { id },
      relations: ['famille', 'couleur', 'modele'],
    });
    if (!article) throw new NotFoundException(`Article ${id} introuvable`);
    const nb = await this.nbVariantes([id]);
    return { ...article, nbVariantes: nb.get(id) ?? 0, libelleType: LIBELLE_TYPE[article.type] ?? article.type };
  }

  // ── Variantes de couleur ─────────────────────────────────────────────────────
  async variantes(modeleId: string) {
    return this.repo.find({ where: { modeleId }, relations: ['couleur'], order: { reference: 'ASC' } });
  }

  /**
   * Crée une variante par couleur : référence MODELE-COULEUR, désignation + couleur,
   * mêmes caractéristiques que le modèle. La nomenclature du modèle sert à toutes les variantes.
   */
  async creerVariantes(modeleId: string, dto: CreerVariantesDto, userId: string) {
    return this.dataSource.transaction(async (em) => {
      const modele = await em.findOne(Article, { where: { id: modeleId } });
      if (!modele) throw new NotFoundException('Article introuvable');
      if (modele.modeleId) throw new BadRequestException('Cet article est déjà une variante : créez les variantes depuis son modèle');
      const couleurs = await em.find(Couleur, { where: dto.couleurIds.map((id) => ({ id })) });
      if (couleurs.length !== new Set(dto.couleurIds).size) throw new NotFoundException('Couleur introuvable');
      const crees: Article[] = [];
      const existantes: string[] = [];
      for (const c of couleurs) {
        const deja = await em.findOne(Article, { where: { modeleId, couleurId: c.id } });
        if (deja) { existantes.push(deja.reference); continue; }
        const reference = `${modele.reference}-${c.code}`.slice(0, 50);
        if (await em.findOne(Article, { where: { reference } })) throw new ConflictException(`La référence ${reference} existe déjà`);
        const { id, createdAt, updatedAt, cump, codeBarre, photoUrl, couleur, modele: _m, famille, unite, emplacementDefaut, ...copie } = modele as any;
        crees.push(await em.save(Article, em.create(Article, {
          ...copie, reference, designation: `${modele.designation} ${c.libelle}`.slice(0, 200),
          modeleId, couleurId: c.id, createdBy: userId, cump: 0,
        })));
      }
      return { crees: crees.map((a) => ({ id: a.id, reference: a.reference })), existantes, variantes: await this.variantesDans(em, modeleId) };
    });
  }

  private variantesDans(em: EntityManager, modeleId: string) {
    return em.find(Article, { where: { modeleId }, relations: ['couleur'], order: { reference: 'ASC' } });
  }

  // ── Couleurs ─────────────────────────────────────────────────────────────────
  listerCouleurs() {
    return this.dataSource.query(`
      SELECT c.id, c.code, c.libelle, c.code_ral AS "codeRal", c.hex, c.clarte, c.masterbatch_id AS "masterbatchId",
             c.dosage_pct AS "dosagePct", c.actif, m.reference AS "masterbatchReference", m.designation AS "masterbatchDesignation",
             (SELECT count(*)::int FROM articles a WHERE a.couleur_id = c.id) AS "nbArticles"
      FROM couleurs c LEFT JOIN articles m ON m.id = c.masterbatch_id
      ORDER BY c.clarte, c.code`);
  }

  async enregistrerCouleur(dto: CouleurDto, id?: string) {
    if (dto.masterbatchId) {
      const [m] = await this.dataSource.query('SELECT id FROM articles WHERE id = $1', [dto.masterbatchId]);
      if (!m) throw new NotFoundException('Mélange-maître introuvable');
    }
    const repo = this.dataSource.getRepository(Couleur);
    const doublon = await repo.findOne({ where: { code: dto.code } });
    if (doublon && doublon.id !== id) throw new ConflictException(`La couleur ${dto.code} existe déjà`);
    const valeurs = {
      code: dto.code, libelle: dto.libelle, codeRal: dto.codeRal ?? null, hex: dto.hex.toUpperCase(), clarte: dto.clarte,
      masterbatchId: dto.masterbatchId ?? null, dosagePct: dto.dosagePct ?? 0, actif: dto.actif ?? true,
    };
    if (id) {
      if (!(await repo.findOne({ where: { id } }))) throw new NotFoundException('Couleur introuvable');
      await repo.update(id, valeurs);
    } else {
      id = (await repo.save(repo.create(valeurs))).id;
    }
    return (await this.listerCouleurs()).find((c: any) => c.id === id);
  }

  async supprimerCouleur(id: string) {
    const [{ n }] = await this.dataSource.query('SELECT count(*)::int AS n FROM articles WHERE couleur_id = $1', [id]);
    if (n > 0) throw new ConflictException(`Couleur utilisée par ${n} article(s) : désactivez-la plutôt`);
    await this.dataSource.getRepository(Couleur).delete(id);
    return { supprime: true };
  }

  async findByRef(reference: string) {
    const article = await this.repo.findOne({ where: { reference } });
    if (!article) throw new NotFoundException(`Article ${reference} introuvable`);
    return article;
  }

  async create(dto: CreateArticleDto, userId: string) {
    // RG01 : Référence unique
    const exists = await this.repo.findOne({ where: { reference: dto.reference } });
    if (exists) throw new ConflictException(`Référence ${dto.reference} déjà utilisée`);

    // stock_mini obligatoire pour MP
    if (dto.type === ArticleType.MP && (dto.stockMini === undefined || dto.stockMini < 0)) {
      throw new BadRequestException('stock_mini obligatoire pour les articles de type MP');
    }

    const article = this.repo.create({ ...dto, createdBy: userId });
    const cree = await this.repo.save(article) as unknown as Article;
    return this.findOne(cree.id);
  }

  async update(id: string, dto: Partial<UpdateArticleDto>) {
    const article = await this.findOne(id);

    // Vérifier unicité si la référence change
    if (dto.reference && dto.reference !== article.reference) {
      const exists = await this.repo.findOne({ where: { reference: dto.reference } });
      if (exists) throw new ConflictException(`Référence ${dto.reference} déjà utilisée`);
    }

    await this.repo.update(id, dto);
    return this.findOne(id);
  }

  async desactiver(id: string) {
    await this.findOne(id);
    await this.repo.update(id, { actif: false, obsolete: true });
  }
}

// ── Controller ────────────────────────────────────────────────────────────────
@ApiTags('articles')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('articles')
export class ArticlesController {
  constructor(private readonly service: ArticlesService) {}

  @Get()
  @ApiOperation({ summary: 'Liste les articles avec filtres et pagination' })
  @ApiQuery({ name: 'type', required: false, enum: ArticleType })
  @ApiQuery({ name: 'familleId', required: false })
  @ApiQuery({ name: 'actif', required: false, type: Boolean })
  @ApiQuery({ name: 'search', required: false })
  @ApiQuery({ name: 'page', required: false, type: Number })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'vendable', required: false, type: Boolean })
  @ApiQuery({ name: 'achetable', required: false, type: Boolean })
  @ApiQuery({ name: 'fabrique', required: false, type: Boolean })
  @ApiQuery({ name: 'couleurId', required: false })
  @ApiQuery({ name: 'modeleId', required: false })
  @ApiQuery({ name: 'exclureModeles', required: false, type: Boolean })
  findAll(
    @Query('type') type?: string,
    @Query('familleId') familleId?: string,
    @Query('actif') actif?: string,
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
    @Query('vendable') vendable?: string,
    @Query('achetable') achetable?: string,
    @Query('fabrique') fabrique?: string,
    @Query('couleurId') couleurId?: string,
    @Query('modeleId') modeleId?: string,
    @Query('exclureModeles') exclureModeles?: string,
  ) {
    const bool = (v?: string) => (v === undefined || v === '' ? undefined : v === 'true');
    return this.service.findAll({
      type, familleId, search, page, limit, couleurId, modeleId,
      actif: bool(actif), vendable: bool(vendable), achetable: bool(achetable), fabrique: bool(fabrique),
      exclureModeles: exclureModeles === 'true',
    });
  }

  @Get(':id/variantes')
  @ApiOperation({ summary: 'Variantes de couleur d\'un modèle' })
  variantes(@Param('id', IdPgPipe) id: string) {
    return this.service.variantes(id);
  }

  @Post(':id/variantes')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.COMMERCIAL)
  @ApiOperation({ summary: 'Créer les variantes de couleur d\'un modèle' })
  creerVariantes(@Param('id', IdPgPipe) id: string, @Body() dto: CreerVariantesDto, @CurrentUser() user: JwtUser) {
    return this.service.creerVariantes(id, dto, user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Détail d\'un article par UUID' })
  findOne(@Param('id', IdPgPipe) id: string) {
    return this.service.findOne(id);
  }

  @Post()
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.RESP_ACHATS)
  @ApiOperation({ summary: 'Créer un article' })
  create(@Body() dto: CreateArticleDto, @CurrentUser() user: JwtUser) {
    return this.service.create(dto, user.id);
  }

  @Put(':id')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD, UserRole.RESP_ACHATS)
  @ApiOperation({ summary: 'Modifier un article' })
  update(
    @Param('id', IdPgPipe) id: string,
    @Body() dto: UpdateArticleDto,
  ) {
    return this.service.update(id, dto);
  }

  @Put(':id/desactiver')
  @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Désactiver un article (soft delete)' })
  desactiver(@Param('id', IdPgPipe) id: string) {
    return this.service.desactiver(id);
  }
}

// ── Controller Familles ───────────────────────────────────────────────────────
@ApiTags('articles')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('familles-articles')
export class FamillesController {
  constructor(private readonly service: ArticlesService) {}

  @Get()
  @ApiOperation({ summary: 'Liste toutes les familles d\'articles' })
  findAll() {
    return this.service.findAllFamilles();
  }

  @Post()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Créer une famille d\'articles' })
  create(@Body() dto: CreateFamilleArticleDto) {
    return this.service.createFamille(dto);
  }
}

// ── Controller Couleurs ───────────────────────────────────────────────────────
@ApiTags('articles')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('couleurs')
export class CouleursController {
  constructor(private readonly service: ArticlesService) {}

  private id(v: string) { if (!UUID_PG_REGEX.test(v)) throw new BadRequestException('Identifiant invalide'); return v; }

  @Get() @ApiOperation({ summary: 'Couleurs (clair → foncé), mélange-maître et dosage' })
  lister() { return this.service.listerCouleurs(); }

  @Post() @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  creer(@Body() dto: CouleurDto) { return this.service.enregistrerCouleur(dto); }

  @Put(':id') @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  modifier(@Param('id') id: string, @Body() dto: CouleurDto) { return this.service.enregistrerCouleur(dto, this.id(id)); }

  @Delete(':id') @Roles(UserRole.ADMIN, UserRole.RESP_PROD)
  supprimer(@Param('id') id: string) { return this.service.supprimerCouleur(this.id(id)); }
}

// ── Module ────────────────────────────────────────────────────────────────────
@Module({
  imports: [TypeOrmModule.forFeature([Article, FamilleArticle, Couleur])],
  controllers: [ArticlesController, FamillesController, CouleursController],
  providers: [ArticlesService],
  exports: [ArticlesService],
})
export class ArticlesModule {}