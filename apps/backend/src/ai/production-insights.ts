export interface IntervalleProduction {
  debut: string;
  bonnes: number;
  rebuts: number;
}

export interface SignalProduction {
  type: 'CADENCE_EN_BAISSE' | 'REBUTS_EN_HAUSSE';
  observation: string;
  action: string;
  reference: number;
  recent: number;
  unite: string;
}

const arrondir = (n: number) => Math.round(n * 10) / 10;

/** Compare 60 minutes de référence aux 15 dernières minutes complètes. */
export function analyserProduction(intervalles: IntervalleProduction[], fin: Date, reste?: number) {
  const pas = 300_000;
  const borne = Math.floor(fin.getTime() / pas) * pas;
  const cases = new Map<number, { bonnes: number; rebuts: number }>();
  for (const i of intervalles) {
    const t = new Date(i.debut).getTime();
    if (!Number.isFinite(t) || t < borne - 15 * pas || t >= borne || t % pas !== 0 ||
      !Number.isFinite(i.bonnes) || !Number.isFinite(i.rebuts) || i.bonnes < 0 || i.rebuts < 0) continue;
    const precedent = cases.get(t) || { bonnes: 0, rebuts: 0 };
    cases.set(t, { bonnes: precedent.bonnes + i.bonnes, rebuts: precedent.rebuts + i.rebuts });
  }
  const ancien = { bonnes: 0, rebuts: 0, cases: 0 };
  const recent = { bonnes: 0, rebuts: 0, cases: 0 };
  for (const [t, v] of cases) {
    const cible = t < borne - 3 * pas ? ancien : recent;
    cible.bonnes += v.bonnes; cible.rebuts += v.rebuts; cible.cases++;
  }
  const totalAncien = ancien.bonnes + ancien.rebuts;
  const totalRecent = recent.bonnes + recent.rebuts;
  // Les intervalles sans comptage sont inconnus, donc exclus de toute comparaison.
  const comparable = ancien.cases >= 9 && recent.cases === 3 && totalAncien >= 20 && totalRecent >= 5;
  const signaux: SignalProduction[] = [];
  if (comparable) {
    const cadenceAvant = totalAncien * 60 / (ancien.cases * 5);
    const cadenceRecent = totalRecent * 60 / (recent.cases * 5);
    if (cadenceRecent <= cadenceAvant * 0.8) signaux.push({
      type: 'CADENCE_EN_BAISSE', reference: arrondir(cadenceAvant), recent: arrondir(cadenceRecent), unite: 'pièces/h',
      observation: 'La cadence récente est au moins 20 % sous la référence.',
      action: 'Vérifier les arrêts, les changements de série et l’alimentation du poste.',
    });
    const pAvant = ancien.rebuts / totalAncien;
    const pRecent = recent.rebuts / totalRecent;
    // Test de différence de proportions avec variance groupée et seuil conservateur.
    const p = (ancien.rebuts + recent.rebuts) / (totalAncien + totalRecent);
    const erreur = Math.sqrt(p * (1 - p) * (1 / totalAncien + 1 / totalRecent));
    if (totalRecent >= 20 && pRecent - pAvant >= 0.03 && erreur > 0 && (pRecent - pAvant) / erreur >= 1.96) signaux.push({
      type: 'REBUTS_EN_HAUSSE', reference: arrondir(pAvant * 100), recent: arrondir(pRecent * 100), unite: '%',
      observation: 'Le taux de rebut augmente avec un écart statistiquement notable.',
      action: 'Contrôler un échantillon et vérifier les paramètres de fabrication avec la qualité.',
    });
  }
  const cadenceBonne = recent.cases === 3 && recent.bonnes >= 5 ? arrondir(recent.bonnes * 4) : null;
  const heuresRestantes = cadenceBonne && reste != null && Number.isFinite(reste) && reste > 0 ? reste / cadenceBonne : null;
  return {
    statut: comparable ? 'ANALYSE_DISPONIBLE' : 'HISTORIQUE_INSUFFISANT',
    fin: new Date(borne).toISOString(), minutesReference: ancien.cases * 5, minutesRecentes: recent.cases * 5,
    cadenceReference: comparable ? arrondir(totalAncien * 60 / (ancien.cases * 5)) : null,
    cadenceRecente: comparable ? arrondir(totalRecent * 60 / (recent.cases * 5)) : null,
    rebutReferencePct: comparable ? arrondir(100 * ancien.rebuts / totalAncien) : null,
    rebutRecentPct: comparable ? arrondir(100 * recent.rebuts / totalRecent) : null,
    signaux, cadenceBonne, heuresRestantes: heuresRestantes != null ? arrondir(heuresRestantes) : null,
  };
}

/** Scénarios pédagogiques isolés des données de l’atelier. */
export function scenarioProduction(type: 'NORMAL' | 'CADENCE' | 'REBUT', maintenant: Date, cadenceNominale = 1200) {
  const borne = Math.floor(maintenant.getTime() / 300_000) * 300_000;
  const volume = Math.max(1, Math.round(cadenceNominale / 12));
  const intervalles = Array.from({ length: 15 }, (_, i) => {
    const total = i >= 12 && type === 'CADENCE' ? Math.max(1, Math.round(volume * 0.24)) : volume;
    const rebuts = Math.round(total * (i >= 12 && type === 'REBUT' ? 0.28 : 0.02));
    return { debut: new Date(borne - (15 - i) * 300_000).toISOString(), bonnes: total - rebuts, rebuts };
  });
  return analyserProduction(intervalles, maintenant, 250);
}
