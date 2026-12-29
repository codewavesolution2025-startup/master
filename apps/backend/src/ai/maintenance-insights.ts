export interface EtatMaintenance {
  defauts7j: number;
  defautsPrecedents: number;
  minutesObservation: number;
  echeancesDepassees: number;
  interventionEnCours: boolean;
  alarmeActive: boolean;
  enLigne: boolean;
}

/** Priorité de contrôle, sans estimation de probabilité de panne. */
export function analyserMaintenance(m: EtatMaintenance) {
  const raisons: { constat: string; verification: string }[] = [];
  let priorite: 'URGENTE' | 'A_VERIFIER' | 'SUIVI' | 'DONNEES_INSUFFISANTES' = 'SUIVI';
  if (m.enLigne && m.alarmeActive) {
    priorite = 'URGENTE';
    raisons.push({ constat: 'Défaut ou alarme actif signalé.', verification: 'Faire examiner l’alarme par un technicien habilité selon la procédure du site.' });
  }
  if (m.echeancesDepassees > 0) {
    if (priorite !== 'URGENTE') priorite = 'A_VERIFIER';
    raisons.push({ constat: `${m.echeancesDepassees} plan(s) de maintenance en retard.`, verification: 'Vérifier les échéances et organiser le contrôle avec la maintenance.' });
  }
  if (m.defauts7j >= 3 && m.minutesObservation >= 1440) {
    if (priorite !== 'URGENTE') priorite = 'A_VERIFIER';
    raisons.push({ constat: `${m.defauts7j} épisodes de défaut enregistrés sur 7 jours.`, verification: 'Examiner le journal des défauts et les interventions associées.' });
  }
  if (m.minutesObservation >= 14 * 1440 - 60 && m.defauts7j >= 2 && m.defauts7j >= 2 * m.defautsPrecedents) {
    if (priorite !== 'URGENTE') priorite = 'A_VERIFIER';
    raisons.push({ constat: `Défauts en hausse : ${m.defautsPrecedents} puis ${m.defauts7j} sur deux périodes de 7 jours.`, verification: 'Comparer les conditions de fonctionnement des deux périodes.' });
  }
  if (!m.enLigne || m.minutesObservation < 1440) {
    if (priorite === 'SUIVI') priorite = 'DONNEES_INSUFFISANTES';
    raisons.push({ constat: 'Historique récent ou communication insuffisants.', verification: 'Vérifier la disponibilité des données avant de conclure.' });
  }
  if (m.interventionEnCours) raisons.push({ constat: 'Une intervention est déjà en cours.', verification: 'Consulter son suivi avant de planifier une nouvelle intervention.' });
  return { priorite, raisons };
}
