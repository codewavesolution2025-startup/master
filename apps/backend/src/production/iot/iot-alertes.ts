export interface SnapshotMachine {
  enLigne: boolean;
  etat: string;
  alarme?: string | null;
  performance1h?: number | null;
  minutesObservees1h?: number | null;
  bonnes1h?: number | null;
  rebuts1h?: number | null;
  arretsJour?: number | null;
  configuration?: Record<string, unknown> | null;
}

export interface AlerteMachine {
  code: 'HORS_LIGNE' | 'ALARME_ACTIVE' | 'CADENCE_BASSE' | 'TAUX_REBUT_ELEVE' | 'ARRETS_REPETES';
  severite: 'warning' | 'critical';
  message: string;
  mesure?: number;
  seuil?: number;
}

const seuil = (configuration: Record<string, unknown> | null | undefined, cle: string, valeurDefaut: number, min: number, max: number) => {
  const n = Number(configuration?.[cle]);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : valeurDefaut;
};

/** Alertes opérationnelles explicables ; elles ne commandent jamais la machine. */
export function analyserSnapshotMachine(m: SnapshotMachine): AlerteMachine[] {
  const alertes: AlerteMachine[] = [];
  if (!m.enLigne) {
    alertes.push({ code: 'HORS_LIGNE', severite: 'critical', message: 'Aucun signal récent reçu de la machine.' });
    return alertes;
  }

  if (m.alarme) {
    alertes.push({ code: 'ALARME_ACTIVE', severite: 'critical', message: `Alarme automate active : ${m.alarme}.` });
  }

  const config = m.configuration;
  const seuilPerformance = seuil(config, 'seuilPerformancePct', 75, 1, 100);
  const observation = Number(m.minutesObservees1h || 0);
  if (observation >= 15 && m.performance1h != null && Number(m.performance1h) < seuilPerformance) {
    alertes.push({
      code: 'CADENCE_BASSE', severite: 'warning',
      message: `Cadence sous ${seuilPerformance}% du nominal après ${Math.round(observation)} min observées.`,
      mesure: Number(m.performance1h), seuil: seuilPerformance,
    });
  }

  const bonnes = Number(m.bonnes1h || 0);
  const rebuts = Number(m.rebuts1h || 0);
  const total = bonnes + rebuts;
  const seuilRebut = seuil(config, 'seuilRebutPct', 5, 0.1, 100);
  const tauxRebut = total > 0 ? (rebuts / total) * 100 : 0;
  if (total >= 10 && tauxRebut >= seuilRebut) {
    alertes.push({
      code: 'TAUX_REBUT_ELEVE', severite: 'warning',
      message: `Taux de rebut à ${tauxRebut.toFixed(1)}% sur ${total} pièces (seuil ${seuilRebut}%).`,
      mesure: Math.round(tauxRebut * 10) / 10, seuil: seuilRebut,
    });
  }

  const seuilArrets = seuil(config, 'seuilArretsJour', 3, 1, 100);
  const arrets = Number(m.arretsJour || 0);
  if (arrets >= seuilArrets) {
    alertes.push({
      code: 'ARRETS_REPETES', severite: 'warning',
      message: `${arrets} arrêts enregistrés aujourd’hui (seuil ${seuilArrets}).`,
      mesure: arrets, seuil: seuilArrets,
    });
  }
  return alertes;
}
