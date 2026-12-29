import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ConnexionMachine } from '../../database/entities/connexion-machine.entity';
import { IotIngestionService, SignalMachine } from './iot-ingestion.service';

// ═══════════════════════════════════════════════════════════════════════════
// Simulateur d'automates
//
// Fait « tourner » les machines dont la connexion a le protocole SIMULATEUR :
// marche avec comptage des pièces à la cadence nominale, arrêts courts,
// pannes avec code alarme. Les signaux passent par la même ingestion
// qu'une vraie passerelle : arrêts, états machine et TRS se remplissent seuls.
//
// Activation : variable IOT_SIMULATEUR=true au démarrage, ou depuis l'écran Supervision.
// ═══════════════════════════════════════════════════════════════════════════

interface EtatSimule {
  etat: 'MARCHE' | 'ARRET' | 'DEFAUT';
  ticksRestants: number;
  reliquat: number;      // fraction de pièce accumulée
}

const ALARMES = [
  'E101 Surchauffe broche',
  'E205 Bourrage alimentation',
  'E310 Arrêt d\'urgence',
  'E412 Pression hydraulique basse',
  'E530 Casse outil',
];

const alea = (min: number, max: number) => Math.floor(min + Math.random() * (max - min + 1));

@Injectable()
export class IotSimulateurService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('SimulateurAutomates');
  private timer: NodeJS.Timeout | null = null;
  private timerPurge: NodeJS.Timeout | null = null;
  private enCours = false;
  private etats = new Map<string, EtatSimule>();
  private derniereTicks = 0;
  readonly periodeMs: number;
  private readonly retentionJours: number;

  constructor(
    private readonly dataSource: DataSource,
    private readonly ingestion: IotIngestionService,
    config: ConfigService,
  ) {
    this.periodeMs = Math.max(1000, Number(config.get('IOT_SIMULATEUR_PERIODE_MS', 5000)));
    this.retentionJours = Math.max(1, Number(config.get('IOT_RETENTION_JOURS', 30)));
    if (!process.env.VERCEL) {
      // Purge du journal brut, que le simulateur tourne ou non
      this.timerPurge = setInterval(() => void this.purger().catch(() => {}), 3_600_000);
      if (config.get('IOT_SIMULATEUR') === 'true') this.demarrer();
    }
  }

  onModuleInit() { /* démarrage géré dans le constructeur */ }
  onModuleDestroy() {
    this.arreter();
    if (this.timerPurge) clearInterval(this.timerPurge);
  }

  get actif() { return !!this.timer; }

  statut() {
    return {
      actif: this.actif,
      periodeSec: this.periodeMs / 1000,
      machines: [...this.etats.entries()].map(([machineId, e]) => ({ machineId, etat: e.etat })),
      dernierCycle: this.derniereTicks ? new Date(this.derniereTicks) : null,
    };
  }

  demarrer() {
    if (this.timer) return this.statut();
    this.timer = setInterval(() => void this.cycle(), this.periodeMs);
    this.logger.log(`Simulateur démarré (cycle ${this.periodeMs / 1000} s)`);
    void this.cycle();
    return this.statut();
  }

  arreter() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      this.logger.log('Simulateur arrêté');
    }
    return this.statut();
  }

  /** Un cycle : un lot de signaux par machine simulée */
  async cycle() {
    if (this.enCours) return;
    this.enCours = true;
    try {
      const connexions = await this.dataSource.getRepository(ConnexionMachine).find({
        where: { protocole: 'SIMULATEUR', actif: true },
      });
      const vues = new Set<string>();
      for (const cnx of connexions) {
        vues.add(cnx.machineId);
        const signaux = this.avancer(cnx);
        try {
          await this.ingestion.traiter(cnx.machineId, signaux);
        } catch (e: any) {
          this.logger.warn(`Machine ${cnx.machineId} : ${e?.message}`);
        }
      }
      for (const id of [...this.etats.keys()]) if (!vues.has(id)) this.etats.delete(id);
      this.derniereTicks = Date.now();
    } catch (e: any) {
      this.logger.error(`Cycle simulateur en échec : ${e?.message}`);
    } finally {
      this.enCours = false;
    }
  }

  /** Fait avancer une machine d'un cycle et retourne ses signaux */
  private avancer(cnx: ConnexionMachine): SignalMachine[] {
    let s = this.etats.get(cnx.machineId);
    const signaux: SignalMachine[] = [];
    if (!s) {
      s = { etat: 'MARCHE', ticksRestants: 0, reliquat: 0 };
      this.etats.set(cnx.machineId, s);
      signaux.push({ etat: 'MARCHE' });
    }

    if (s.etat === 'MARCHE') {
      // Pièces produites pendant le cycle, à 85-100 % de la cadence nominale
      const pieces = (Number(cnx.cadenceNominale) / 3600) * (this.periodeMs / 1000) * (0.85 + Math.random() * 0.15) + s.reliquat;
      const entieres = Math.floor(pieces);
      s.reliquat = pieces - entieres;
      let rebuts = 0;
      for (let i = 0; i < entieres; i++) if (Math.random() < 0.03) rebuts++;
      if (entieres > 0) signaux.push({ bonnes: entieres - rebuts, rebuts });

      const t = Math.random();
      if (t < 0.006) {
        s.etat = 'DEFAUT';
        s.ticksRestants = alea(12, 60);          // 1 à 5 min avec un cycle de 5 s
        signaux.push({ etat: 'DEFAUT', alarme: ALARMES[alea(0, ALARMES.length - 1)] });
      } else if (t < 0.036) {
        s.etat = 'ARRET';
        s.ticksRestants = alea(2, 30);           // 10 s à 2 min 30 (micro-arrêts compris)
        signaux.push({ etat: 'ARRET' });
      }
    } else if (--s.ticksRestants <= 0) {
      s.etat = 'MARCHE';
      signaux.push({ etat: 'MARCHE', alarme: '' });
    }
    return signaux;
  }

  /** Purge du journal brut au-delà de la durée de rétention (IOT_RETENTION_JOURS, 30 par défaut) */
  private async purger() {
    const limite = new Date(Date.now() - this.retentionJours * 86_400_000);
    await this.dataSource.query('DELETE FROM evenements_machine WHERE horodatage < $1', [limite]);
  }
}
