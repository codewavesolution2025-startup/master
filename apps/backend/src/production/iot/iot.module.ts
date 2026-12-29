import {
  Controller, Get, Post, Put, Param, Body, Query, Headers,
  UseGuards, Module, Injectable, HttpCode,
  NotFoundException, BadRequestException, ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation, ApiProperty, ApiQuery, ApiHeader } from '@nestjs/swagger';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Type } from 'class-transformer';
import {
  IsOptional, IsString, IsIn, IsNumber, IsBoolean, IsObject, IsDateString,
  MaxLength, Min, Max, IsArray, ArrayMaxSize, ArrayMinSize, ValidateNested,
} from 'class-validator';
import {
  ConnexionMachine, EvenementMachine, PROTOCOLES_MACHINE, ProtocoleMachine,
} from '../../database/entities/connexion-machine.entity';
import { Machine } from '../../database/entities/ressource.entity';
import { UserRole } from '../../database/entities/enums';
import { JwtAuthGuard, RolesGuard } from '../../auth/guards/auth.guard';
import { Roles, Public } from '../../auth/decorators/auth.decorators';
import { IsUuid, UUID_PG_REGEX } from '../../common/validators/is-uuid';
import { ArretsModule } from '../arrets/arrets.module';
import { IotIngestionService, hacherJeton, genererJeton } from './iot-ingestion.service';
import { IotSimulateurService } from './iot-simulateur.service';
import { analyserSnapshotMachine } from './iot-alertes';

// ═══════════════════════════════════════════════════════════════════════════
// Connexion des machines / automates
//
//  Passerelle → POST /iot/signaux (en-tête X-Machine-Token) : état, alarmes, comptage
//  ERP        → connexions, supervision temps réel, journal, simulateur
// ═══════════════════════════════════════════════════════════════════════════

const ROLES_CONFIG = [UserRole.ADMIN, UserRole.RESP_PROD];
/** Au-delà de ce délai sans signal, la machine est considérée hors ligne */
const DELAI_HORS_LIGNE_S = 60;

// ── DTOs ─────────────────────────────────────────────────────────────────────
export class SignalDto {
  @ApiProperty({ required: false, description: 'ISO 8601 ; maintenant si absent' })
  @IsOptional() @IsDateString() horodatage?: string;

  @ApiProperty({ required: false, enum: ['MARCHE', 'ARRET', 'DEFAUT'] })
  @IsOptional() @IsIn(['MARCHE', 'ARRET', 'DEFAUT']) etat?: 'MARCHE' | 'ARRET' | 'DEFAUT';

  @ApiProperty({ required: false, description: 'Code / libellé alarme ; chaîne vide = acquittée' })
  @IsOptional() @IsString() @MaxLength(50) alarme?: string;

  @ApiProperty({ required: false, description: 'Pièces bonnes depuis le dernier envoi' })
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) bonnes?: number;

  @ApiProperty({ required: false, description: 'Rebuts depuis le dernier envoi' })
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) rebuts?: number;

  @ApiProperty({ required: false, description: 'Compteur cumulé de pièces bonnes lu dans l\'automate' })
  @IsOptional() @IsNumber() @Min(0) totalBonnes?: number;

  @ApiProperty({ required: false, description: 'Compteur cumulé de rebuts lu dans l\'automate' })
  @IsOptional() @IsNumber() @Min(0) totalRebuts?: number;

  @ApiProperty({ required: false, description: 'Valeurs libres (température, vitesse…)' })
  @IsOptional() @IsObject() donnees?: Record<string, any>;
}

export class LotSignauxDto {
  @ApiProperty({ type: [SignalDto], description: 'Liste vide = simple signe de vie' })
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SignalDto)
  signaux: SignalDto[];
}

export class CreerConnexionDto {
  @ApiProperty() @IsUuid() machineId: string;
  @ApiProperty({ enum: PROTOCOLES_MACHINE }) @IsIn(PROTOCOLES_MACHINE as unknown as string[]) protocole: ProtocoleMachine;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(255) adresse?: string;
  @ApiProperty({ required: false, description: 'Pièces / heure' }) @IsOptional() @IsNumber() @Min(0.01) cadenceNominale?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsObject() configuration?: Record<string, any>;
}

export class ModifierConnexionDto {
  @ApiProperty({ required: false, enum: PROTOCOLES_MACHINE }) @IsOptional() @IsIn(PROTOCOLES_MACHINE as unknown as string[]) protocole?: ProtocoleMachine;
  @ApiProperty({ required: false }) @IsOptional() @IsString() @MaxLength(255) adresse?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0.01) cadenceNominale?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsObject() configuration?: Record<string, any>;
  @ApiProperty({ required: false }) @IsOptional() @IsBoolean() actif?: boolean;
}

export class SimulateurDto {
  @ApiProperty() @IsBoolean() actif: boolean;
}

// ── Service ──────────────────────────────────────────────────────────────────
@Injectable()
export class IotService {
  constructor(
    @InjectRepository(ConnexionMachine) private readonly repo: Repository<ConnexionMachine>,
    private readonly dataSource: DataSource,
  ) {}

  private verifierId(id: string, quoi = 'Identifiant') {
    if (!UUID_PG_REGEX.test(id)) throw new BadRequestException(`${quoi} invalide`);
  }

  async creer(dto: CreerConnexionDto) {
    const machine = await this.dataSource.getRepository(Machine).findOne({ where: { id: dto.machineId } });
    if (!machine) throw new NotFoundException('Machine introuvable');
    if (await this.repo.exist({ where: { machineId: dto.machineId } })) {
      throw new ConflictException(`La machine ${machine.code} est déjà connectée`);
    }
    const jeton = genererJeton();
    const cnx = await this.repo.save(this.repo.create({
      machineId: dto.machineId,
      protocole: dto.protocole,
      adresse: dto.adresse ?? null,
      cadenceNominale: dto.cadenceNominale ?? 60,
      configuration: dto.configuration ?? {},
      jeton: hacherJeton(jeton),
    }));
    // Le jeton en clair n'est renvoyé qu'une fois : à recopier dans la passerelle
    return { ...(await this.trouver(cnx.id)), jeton };
  }

  async modifier(id: string, dto: ModifierConnexionDto) {
    this.verifierId(id);
    const cnx = await this.repo.findOne({ where: { id } });
    if (!cnx) throw new NotFoundException('Connexion introuvable');
    // Fusion : les clés envoyées remplacent les anciennes, les autres (dont les derniers compteurs lus) sont conservées
    const configuration = dto.configuration ? { ...(cnx.configuration || {}), ...dto.configuration } : undefined;
    await this.repo.update(id, {
      ...(dto.protocole ? { protocole: dto.protocole } : {}),
      ...(dto.adresse !== undefined ? { adresse: dto.adresse || null } : {}),
      ...(dto.cadenceNominale ? { cadenceNominale: dto.cadenceNominale } : {}),
      ...(configuration ? { configuration } : {}),
      ...(dto.actif !== undefined ? { actif: dto.actif } : {}),
    });
    return this.trouver(id);
  }

  async regenererJeton(id: string) {
    this.verifierId(id);
    if (!(await this.repo.exist({ where: { id } }))) throw new NotFoundException('Connexion introuvable');
    const jeton = genererJeton();
    await this.repo.update(id, { jeton: hacherJeton(jeton) });
    return { id, jeton };
  }

  private async trouver(id: string) {
    return this.repo.findOne({ where: { id }, relations: ['machine'] });
  }

  /** Vue temps réel : état, en ligne, OF en cours, cadence de la dernière heure, arrêts du jour */
  async supervision() {
    const maintenant = new Date();
    const ilYaUneHeure = new Date(maintenant.getTime() - 3_600_000);
    const debutJour = new Date(maintenant); debutJour.setHours(0, 0, 0, 0);

    const lignes: any[] = await this.dataSource.query(`
      SELECT c.id, c.machine_id, c.protocole, c.adresse, c.cadence_nominale, c.actif, c.configuration,
             c.etat_courant, c.depuis, c.alarme_courante, c.compteur_bonnes, c.compteur_rebuts,
             c.derniere_communication,
             m.code AS machine_code, m.nom AS machine_nom, m.etat AS machine_etat,
             p.id AS poste_id, p.code AS poste_code, p.libelle AS poste_libelle,
             h.bonnes_1h, h.rebuts_1h, h.premier_1h,
             ar.nb_arrets_jour, ar.arret_min_jour,
             op.op_id, op.op_libelle, op.numero_op, op.qte_bonne AS op_qte_bonne, op.qte_rebut AS op_qte_rebut,
             op.of_reference, op.of_quantite, op.article_reference
      FROM connexions_machine c
      JOIN machines m ON m.id = c.machine_id
      LEFT JOIN postes_charge p ON p.id = m.poste_charge_id
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(e.quantite_bonne), 0) AS bonnes_1h, COALESCE(SUM(e.quantite_rebut), 0) AS rebuts_1h,
               MIN(e.horodatage) AS premier_1h
        FROM evenements_machine e WHERE e.machine_id = c.machine_id AND e.horodatage >= $1
      ) h ON true
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS nb_arrets_jour,
               COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(a.date_fin, $3::timestamp) - GREATEST(a.date_debut, $2::timestamp))) / 60), 0) AS arret_min_jour
        FROM arrets_production a
        WHERE a.machine_id = c.machine_id AND COALESCE(a.date_fin, $3::timestamp) > $2::timestamp
      ) ar ON true
      LEFT JOIN LATERAL (
        SELECT o.id AS op_id, o.libelle AS op_libelle, o.numero_op, o.qte_bonne, o.qte_rebut,
               f.reference AS of_reference, f.quantite_prevue AS of_quantite, art.reference AS article_reference
        FROM of_operations o
        JOIN ordres_fabrication f ON f.id = o.of_id
        LEFT JOIN articles art ON art.id = f.article_id
        WHERE o.statut = 'EN_COURS'
          AND (o.machine_id = c.machine_id OR (o.machine_id IS NULL AND o.poste_charge_id = m.poste_charge_id))
        ORDER BY (o.machine_id = c.machine_id) DESC NULLS LAST, o.date_debut_reelle DESC NULLS LAST
        LIMIT 1
      ) op ON true
      ORDER BY m.code
    `, [ilYaUneHeure, debutJour, maintenant]);

    const machines = lignes.map((l) => {
      const derniere = l.derniere_communication ? new Date(l.derniere_communication) : null;
      const enLigne = !!derniere && l.actif && (maintenant.getTime() - derniere.getTime()) / 1000 <= DELAI_HORS_LIGNE_S;
      const cadence = Number(l.cadence_nominale);
      const pieces1h = Number(l.bonnes_1h) + Number(l.rebuts_1h);
      // Fenêtre réelle d'observation : 1 h, ou moins si la machine vient d'être connectée (au moins 5 min)
      const debutFenetre = l.premier_1h ? Math.max(ilYaUneHeure.getTime(), new Date(l.premier_1h).getTime()) : ilYaUneHeure.getTime();
      const fenetreH = Math.max(5 / 60, (maintenant.getTime() - debutFenetre) / 3_600_000);
      const cadenceReelle = pieces1h / fenetreH;
      const etatObserve = enLigne ? l.etat_courant : 'HORS_LIGNE';
      const bonnes1h = Number(l.bonnes_1h);
      const rebuts1h = Number(l.rebuts_1h);
      const performance1h = cadence > 0 && l.premier_1h ? Math.round((cadenceReelle / cadence) * 1000) / 10 : null;
      const arretsJour = Number(l.nb_arrets_jour);
      return {
        connexionId: l.id,
        machineId: l.machine_id, code: l.machine_code, nom: l.machine_nom, etatMachine: l.machine_etat,
        poste: l.poste_id ? { id: l.poste_id, code: l.poste_code, libelle: l.poste_libelle } : null,
        protocole: l.protocole, adresse: l.adresse, actif: l.actif,
        enLigne,
        etat: etatObserve,
        depuis: l.depuis, alarme: l.alarme_courante, derniereCommunication: derniere,
        cadenceNominale: cadence,
        seuilMicroArretSec: Number(l.configuration?.seuilMicroArretSec ?? 60),
        seuilPerformancePct: Number(l.configuration?.seuilPerformancePct ?? 75),
        seuilRebutPct: Number(l.configuration?.seuilRebutPct ?? 5),
        seuilArretsJour: Number(l.configuration?.seuilArretsJour ?? 3),
        cadence1h: Math.round(cadenceReelle),
        performance1h,
        minutesObservees1h: Math.round(fenetreH * 60),
        bonnes1h,
        rebuts1h,
        compteurBonnes: Number(l.compteur_bonnes), compteurRebuts: Number(l.compteur_rebuts),
        arretsJour, arretMinJour: Math.round(Number(l.arret_min_jour)),
        alertes: analyserSnapshotMachine({
          enLigne, etat: etatObserve, alarme: l.alarme_courante,
          performance1h, minutesObservees1h: fenetreH * 60,
          bonnes1h, rebuts1h, arretsJour, configuration: l.configuration,
        }),
        operation: l.op_id ? {
          id: l.op_id, numeroOp: l.numero_op, libelle: l.op_libelle,
          qteBonne: Number(l.op_qte_bonne), qteRebut: Number(l.op_qte_rebut),
          ofReference: l.of_reference, ofQuantite: Number(l.of_quantite), article: l.article_reference,
        } : null,
      };
    });

    const compte = (e: string) => machines.filter((m) => m.etat === e).length;
    return {
      horodatage: maintenant,
      resume: {
        total: machines.length, marche: compte('MARCHE'), arret: compte('ARRET'),
        defaut: compte('DEFAUT'), horsLigne: compte('HORS_LIGNE') + compte('INCONNU'),
      },
      machines,
    };
  }

  async evenements(machineId: string, limite = 100) {
    this.verifierId(machineId, 'Machine');
    return this.dataSource.getRepository(EvenementMachine).find({
      where: { machineId },
      order: { horodatage: 'DESC', id: 'DESC' },
      take: Math.min(500, Math.max(1, limite)),
    });
  }
}

// ── Controllers ──────────────────────────────────────────────────────────────

/** Point d'entrée des passerelles / automates — authentifié par jeton machine, pas par JWT */
@ApiTags('iot')
@Controller('iot')
export class IotPasserelleController {
  constructor(private readonly ingestion: IotIngestionService) {}

  @Public()
  @Post('signaux')
  @HttpCode(200)
  @ApiHeader({ name: 'X-Machine-Token', required: true })
  @ApiOperation({ summary: 'Envoi de signaux machine par une passerelle (état, alarme, comptage)' })
  async signaux(@Headers('x-machine-token') jeton: string, @Body() dto: LotSignauxDto) {
    const cnx = await this.ingestion.authentifier(jeton);
    const bilan = await this.ingestion.traiter(cnx.machineId, dto.signaux);
    return { ok: true, machineId: cnx.machineId, ...bilan };
  }
}

@ApiTags('iot')
@ApiBearerAuth('JWT')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('iot')
export class IotController {
  constructor(
    private readonly service: IotService,
    private readonly simulateur: IotSimulateurService,
  ) {}

  @Get('supervision')
  @ApiOperation({ summary: 'Supervision temps réel des machines connectées' })
  supervision() {
    return this.service.supervision();
  }

  @Post('connexions')
  @Roles(...ROLES_CONFIG)
  @ApiOperation({ summary: 'Connecter une machine (renvoie le jeton de la passerelle, une seule fois)' })
  creer(@Body() dto: CreerConnexionDto) {
    return this.service.creer(dto);
  }

  @Put('connexions/:id')
  @Roles(...ROLES_CONFIG)
  @ApiOperation({ summary: 'Modifier une connexion machine' })
  modifier(@Param('id') id: string, @Body() dto: ModifierConnexionDto) {
    return this.service.modifier(id, dto);
  }

  @Post('connexions/:id/jeton')
  @Roles(...ROLES_CONFIG)
  @ApiOperation({ summary: 'Générer un nouveau jeton (l\'ancien cesse de fonctionner)' })
  regenererJeton(@Param('id') id: string) {
    return this.service.regenererJeton(id);
  }

  @Get('machines/:machineId/evenements')
  @ApiQuery({ name: 'limite', required: false, type: Number })
  @ApiOperation({ summary: 'Journal des signaux reçus d\'une machine' })
  evenements(@Param('machineId') machineId: string, @Query('limite') limite?: string) {
    return this.service.evenements(machineId, limite ? Number(limite) : 100);
  }

  @Get('simulateur')
  @ApiOperation({ summary: 'État du simulateur d\'automates' })
  statutSimulateur() {
    return this.simulateur.statut();
  }

  @Put('simulateur')
  @Roles(...ROLES_CONFIG)
  @ApiOperation({ summary: 'Démarrer / arrêter le simulateur d\'automates' })
  piloterSimulateur(@Body() dto: SimulateurDto) {
    return dto.actif ? this.simulateur.demarrer() : this.simulateur.arreter();
  }
}

// ── Module ───────────────────────────────────────────────────────────────────
@Module({
  imports: [TypeOrmModule.forFeature([ConnexionMachine, EvenementMachine, Machine]), ArretsModule],
  controllers: [IotPasserelleController, IotController],
  providers: [IotService, IotIngestionService, IotSimulateurService],
})
export class IotModule {}
