import { analyserDerive, SerieQualite } from './derive-qualite';

const serie = (valeurs: number[]): SerieQualite => ({ critereId: 'c', libelle: 'Diamètre', unite: 'mm',
  nominal: 10, toleranceMoins: 0.1, tolerancePlus: 0.1, machine: 'R1',
  points: valeurs.map((valeur, i) => ({ controleId: String(i), date: new Date(Date.UTC(2026, 0, i + 1)).toISOString(), valeur })) });

describe('analyse des dérives qualité', () => {
  it('signale une projection vers la limite haute', () => {
    const r = analyserDerive(serie([10.01, 10.02, 10.04, 10.05, 10.07, 10.08]));
    expect(r?.niveau).toBe('DERIVE');
    expect(r!.projection).toBeGreaterThan(r!.max);
    expect(r!.r2).toBeGreaterThan(0.9);
  });
  it('détecte une dérive descendante et une mesure hors tolérance', () => {
    expect(analyserDerive(serie([10.01, 9.99, 9.97, 9.95, 9.93]))?.niveau).toBe('DERIVE');
    expect(analyserDerive(serie([10.2]))?.niveau).toBe('HORS_TOLERANCE');
  });
  it('évite une alerte de dérive avec peu de données ou une série stable', () => {
    expect(analyserDerive(serie([10, 10.08]))?.niveau).toBe('DONNEES_INSUFFISANTES');
    expect(analyserDerive(serie([10, 10, 10, 10, 10]))?.niveau).toBe('STABLE');
  });
  it('écarte les doublons et les tolérances invalides', () => {
    const s = serie([10, 10.01, 10.02, 10.03]);
    s.points.push(s.points[0]);
    expect(analyserDerive(s)?.points).toHaveLength(4);
    expect(analyserDerive({ ...s, toleranceMoins: -1 })).toBeNull();
  });
});
