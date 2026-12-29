import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { createHash, randomBytes } from 'crypto';
import {
  ConnexionMachine, EvenementMachine, EtatAutomate, TypeEvenementMachine,
} from '../../database/entities/connexion-machine.entity';
import { Machine } from '../../database/entities/ressource.entity';
import { ArretProduction, Motif } from '../../database/entities/suivi-production.entity';
import { ArretsService } from '../arrets/arrets.module';

// ═══════════════════════════════════════════════════════════════════════════
// Ingestion des signaux machine
//
// Un signal peut porter :
//  - un état      : MARCHE | ARRET | DEFAUT  → ouvre / ferme automatiquement un arrêt
//  - une alarme   : code défaut de l'automate (ex. « E205 »)
//  - un comptage  : bonnes / rebuts (incréments) ou totalBonnes / totalRebuts (compteurs cumulés
//                   de l'automate, l'ERP calcule l'écart et gère la remise à zéro)
// Les pièces comptées sont affectées à l'opération d'OF EN_COURS sur la machine (ou son poste).
// ═══════════════════════════════════════════════════════════════════════════

export interface SignalMachine {
  horodatage?: string | Date;
  etat?: 'MARCHE' | 'ARRET' | 'DEFAUT';
  alarme?: string;
  bonnes?: number;
  rebuts?: number;
  totalBonnes?: number;
  totalRebuts?: number;
  donnees?: Record<string, any>;
}

/** Arrêt plus court que ce seuil = micro-arrêt : pas d'arrêt créé, la perte reste dans la performance */
const SEUIL_MICRO_ARRET_S_DEFAUT = 60;

export const hacherJeton = (jeton: string) => createHash('sha256').update(jeton).digest('hex');
export const genererJeton = () => `mch_${randomBytes(24).toString('hex')}`;

@Injectable()
export class IotIngestionService {
  private readonly logger = new Logger('IoT');

  constructor(
    private readonly dataSource: DataSource,
    private readonly arrets: ArretsService,
  ) {}

  /** Identifie la machine à partir du jeton de la passerelle */
  async authentifier(jeton?: string): Promise<ConnexionMachine> {
    if (!jeton) throw new UnauthorizedException('En-tête X-Machine-Token manquant');
    const cnx = await this.dataSource.getRepository(ConnexionMachine).findOne({
      where: { jeton: hacherJeton(jeton.trim()) },
    });
    if (!cnx) throw new UnauthorizedException('Jeton machine invalide');
    if (!cnx.actif) throw new UnauthorizedException('Connexion machine désactivée');
    return cnx;
  }

  /** Traite un lot de signaux d'une machine (dans l'ordre chronologique) */
  async traiter(machineId: string, signaux: SignalMachine[]) {
    const maintenant = new Date();
    const tries = signaux
      .map((s) => ({ ...s, _date: this.dateSignal(s.horodatage, maintenant) }))
      .sort((a, b) => a._date.getTime() - b._date.getTime());

    return this.dataSource.transaction(async (em) => {
      // Un seul traitement à la fois par machine (passerelle + simulateur, envois concurrents)
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`iot:${machineId}`]);

      const cnx = await em.findOne(ConnexionMachine, { where: { machineId } });
      if (!cnx) throw new UnauthorizedException('Machine non connectée');
      const machine = await em.findOne(Machine, { where: { id: machineId } });
      if (!machine) throw new UnauthorizedException('Machine introuvable');

      const bilan = { recus: tries.length, arretsOuverts: 0, arretsFermes: 0, microArrets: 0, bonnes: 0, rebuts: 0 };

      for (const s of tries) {
        const date = s._date;

        // ── Comptage ───────────────────────────────────────────────────────
        let bonnes = this.positif(s.bonnes);
        let rebuts = this.positif(s.rebuts);
        if (s.totalBonnes !== undefined) bonnes += this.ecartCompteur(s.totalBonnes, cnx, 'bonnes');
        if (s.totalRebuts !== undefined) rebuts += this.ecartCompteur(s.totalRebuts, cnx, 'rebuts');

        const type: TypeEvenementMachine = s.etat ? 'ETAT' : (bonnes || rebuts) ? 'COMPTAGE' : s.alarme ? 'ALARME' : 'CONNEXION';
        await em.insert(EvenementMachine, {
          machineId, horodatage: date, type,
          etat: s.etat ?? null, codeAlarme: s.alarme || null, recuLe: maintenant,
          quantiteBonne: bonnes || null, quantiteRebut: rebuts || null,
          donnees: {
            ...(s.donnees ?? (s.totalBonnes !== undefined || s.totalRebuts !== undefined
              ? { totalBonnes: s.totalBonnes, totalRebuts: s.totalRebuts } : {})),
            protocoleSource: cnx.protocole,
          } as Record<string, any>,
        });

        if (bonnes || rebuts) {
          cnx.compteurBonnes = Number(cnx.compteurBonnes) + bonnes;
          cnx.compteurRebuts = Number(cnx.compteurRebuts) + rebuts;
          bilan.bonnes += bonnes; bilan.rebuts += rebuts;
          await this.affecterComptage(em, machine, bonnes, rebuts);
        }

        if (s.alarme !== undefined) cnx.alarmeCourante = s.alarme || null;

        // ── Changement d'état ──────────────────────────────────────────────
        if (s.etat && s.etat !== cnx.etatCourant) {
          const r = await this.changerEtat(em, cnx, machine, s.etat, date, s.alarme);
          bilan.arretsOuverts += r.ouverts; bilan.arretsFermes += r.fermes; bilan.microArrets += r.micro;
          cnx.etatCourant = s.etat;
          cnx.depuis = date;
          if (s.etat === 'MARCHE') cnx.alarmeCourante = null;
        }
      }

      cnx.derniereCommunication = maintenant;
      await em.update(ConnexionMachine, cnx.id, {
        etatCourant: cnx.etatCourant, depuis: cnx.depuis, alarmeCourante: cnx.alarmeCourante,
        compteurBonnes: cnx.compteurBonnes, compteurRebuts: cnx.compteurRebuts,
        derniereCommunication: maintenant,
        configuration: cnx.configuration,
      });
      await this.arrets.synchroniserEtatMachine(em, machineId);
      return bilan;
    });
  }

  // ── Arrêts automatiques ────────────────────────────────────────────────────
  private async changerEtat(
    em: EntityManager, cnx: ConnexionMachine, machine: Machine,
    etat: EtatAutomate, date: Date, alarme?: string,
  ) {
    const r = { ouverts: 0, fermes: 0, micro: 0 };
    const ouvert = await em.findOne(ArretProduction, {
      where: { machineId: machine.id, source: 'AUTOMATE', dateFin: IsNull() },
      relations: ['motif'],
      order: { dateDebut: 'DESC' },
    });

    if (etat === 'MARCHE') {
      if (!ouvert) return r;
      const dureeS = (date.getTime() - new Date(ouvert.dateDebut).getTime()) / 1000;
      const seuil = Number(cnx.configuration?.seuilMicroArretSec ?? SEUIL_MICRO_ARRET_S_DEFAUT);
      if (dureeS < seuil && ouvert.motif?.code === 'AUTO_NQ') {
        // Micro-arrêt : on ne l'enregistre pas comme arrêt (perte de performance, pas de disponibilité)
        await em.delete(ArretProduction, ouvert.id);
        r.micro++;
      } else {
        await em.update(ArretProduction, ouvert.id, { dateFin: date < new Date(ouvert.dateDebut) ? ouvert.dateDebut : date });
        r.fermes++;
      }
      return r;
    }

    // ARRET ou DEFAUT
    if (!machine.posteChargeId) {
      this.logger.warn(`Machine ${machine.code} sans poste de charge : arrêt non enregistré`);
      return r;
    }
    const codeMotif = etat === 'DEFAUT' ? 'PANNE' : 'AUTO_NQ';
    const motif = await em.findOne(Motif, { where: { code: codeMotif } });
    if (!motif) {
      this.logger.warn(`Motif ${codeMotif} absent : arrêt non enregistré`);
      return r;
    }

    if (ouvert) {
      // ARRET → DEFAUT : l'arrêt non qualifié devient une panne
      if (etat === 'DEFAUT' && ouvert.motif?.code === 'AUTO_NQ') {
        await em.update(ArretProduction, ouvert.id, { motifId: motif.id, codeAlarme: alarme ?? ouvert.codeAlarme });
      }
      return r;
    }

    const op = await this.operationEnCours(em, machine);
    await em.insert(ArretProduction, {
      posteChargeId: machine.posteChargeId,
      machineId: machine.id,
      ofId: op?.of_id ?? undefined,
      motifId: motif.id,
      dateDebut: date,
      source: 'AUTOMATE',
      codeAlarme: alarme ?? null,
      commentaire: etat === 'DEFAUT'
        ? `Défaut détecté par l'automate${alarme ? ` (${alarme})` : ''}`
        : 'Arrêt détecté par l\'automate — à qualifier',
    });
    r.ouverts++;
    return r;
  }

  // ── Comptage → opération d'OF en cours ─────────────────────────────────────
  private async affecterComptage(em: EntityManager, machine: Machine, bonnes: number, rebuts: number) {
    const op = await this.operationEnCours(em, machine);
    if (!op) return;
    await em.query(
      `UPDATE of_operations SET qte_bonne = qte_bonne + $2, qte_rebut = qte_rebut + $3 WHERE id = $1`,
      [op.id, bonnes, rebuts],
    );
  }

  /** Opération EN_COURS sur la machine, à défaut sur son poste (sans machine imposée) */
  async operationEnCours(em: EntityManager, machine: Machine): Promise<{ id: string; of_id: string } | null> {
    const [op] = await em.query(`
      SELECT id, of_id FROM of_operations
      WHERE statut = 'EN_COURS'
        AND (machine_id = $1 OR (machine_id IS NULL AND poste_charge_id = $2))
      ORDER BY (machine_id = $1) DESC NULLS LAST, date_debut_reelle DESC NULLS LAST
      LIMIT 1
    `, [machine.id, machine.posteChargeId ?? null]);
    return op ?? null;
  }

  // ── Utilitaires ────────────────────────────────────────────────────────────
  private dateSignal(h: string | Date | undefined, maintenant: Date) {
    if (!h) return maintenant;
    const d = new Date(h);
    if (isNaN(d.getTime())) return maintenant;
    // Horloge automate en avance : on borne à « maintenant »
    return d.getTime() > maintenant.getTime() + 60_000 ? maintenant : d;
  }

  private positif(v?: number) {
    const n = Number(v ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  /** Écart entre deux lectures d'un compteur cumulé de l'automate (remise à zéro gérée) */
  private ecartCompteur(total: number, cnx: ConnexionMachine, cle: 'bonnes' | 'rebuts') {
    const t = Number(total);
    if (!Number.isFinite(t) || t < 0) return 0;
    const conf = { ...(cnx.configuration || {}) };
    const derniers = { ...(conf._derniersTotaux || {}) };
    const precedent = derniers[cle];
    derniers[cle] = t;
    conf._derniersTotaux = derniers;
    cnx.configuration = conf;
    if (precedent === undefined) return 0;          // première lecture : référence
    return t >= precedent ? t - precedent : t;      // t < précédent : compteur remis à zéro
  }
}
