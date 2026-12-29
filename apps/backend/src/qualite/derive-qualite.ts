export interface PointQualite { controleId: string; date: string; valeur: number; reference?: string | null }
export interface SerieQualite {
  critereId: string; libelle: string; unite: string | null; nominal: number;
  toleranceMoins: number; tolerancePlus: number; machine: string | null; points: PointQualite[];
}

/** Analyse descriptive sur les 20 derniers contrôles distincts, dans leur ordre chronologique. */
export function analyserDerive(serie: SerieQualite) {
  const { nominal, toleranceMoins, tolerancePlus } = serie;
  if (![nominal, toleranceMoins, tolerancePlus].every(Number.isFinite) || toleranceMoins < 0 || tolerancePlus < 0) return null;
  const min = nominal - toleranceMoins, max = nominal + tolerancePlus;
  if (!(max > min)) return null;
  const points = [...new Map(serie.points.filter(p => Number.isFinite(p.valeur) && Number.isFinite(Date.parse(p.date)))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.controleId.localeCompare(b.controleId))
    .map(p => [p.controleId, p])).values()].slice(-20);
  if (!points.length) return null;
  const n = points.length, moyenne = points.reduce((s, p) => s + p.valeur, 0) / n;
  const x = (n - 1) / 2;
  const xx = points.reduce((s, _, i) => s + (i - x) ** 2, 0);
  const xy = points.reduce((s, p, i) => s + (i - x) * (p.valeur - moyenne), 0);
  const yy = points.reduce((s, p) => s + (p.valeur - moyenne) ** 2, 0);
  const pente = xx ? xy / xx : 0;
  const r2 = yy && xx ? Math.min(1, xy ** 2 / (xx * yy)) : 0;
  const projection = moyenne + pente * (n + 2 - x);
  const dernier = points[n - 1].valeur;
  const horsTolerance = dernier < min || dernier > max;
  const derive = n >= 5 && r2 >= 0.6 && ((pente > 0 && projection > max) || (pente < 0 && projection < min));
  const niveau = horsTolerance ? 'HORS_TOLERANCE' : derive ? 'DERIVE' : n < 5 ? 'DONNEES_INSUFFISANTES' : 'STABLE';
  return { ...serie, points, min, max, dernier, pente, r2, projection, niveau,
    action: horsTolerance ? 'Examiner le dernier contrôle et appliquer la procédure qualité.' : derive
      ? 'Vérifier le réglage et le moyen de mesure, puis renforcer le contrôle selon la procédure.'
      : n < 5 ? 'Collecter au moins cinq contrôles distincts.' : 'Poursuivre la surveillance.' };
}
