import { analyserProduction, scenarioProduction } from './production-insights';

const fin = new Date('2026-01-01T12:02:00Z');

describe('analyse de production', () => {
  it('ne conclut pas avec un historique vide ou incomplet', () => {
    expect(analyserProduction([], fin, 100)).toMatchObject({ statut: 'HISTORIQUE_INSUFFISANT', signaux: [], heuresRestantes: null });
  });
  it('ne signale aucune dérive sur un fonctionnement stable', () => {
    const a = scenarioProduction('NORMAL', fin);
    expect(a.statut).toBe('ANALYSE_DISPONIBLE');
    expect(a.signaux).toEqual([]);
    expect(a.heuresRestantes).toBeGreaterThan(0);
  });
  it('détecte une baisse de cadence et fournit une vérification', () => {
    const a = scenarioProduction('CADENCE', fin);
    expect(a.signaux.map(s => s.type)).toContain('CADENCE_EN_BAISSE');
    expect(a.signaux[0].action).toBeTruthy();
  });
  it('détecte une hausse significative des rebuts', () => {
    expect(scenarioProduction('REBUT', fin).signaux.map(s => s.type)).toContain('REBUTS_EN_HAUSSE');
  });
  it('ignore les intervalles futurs, invalides et les quantités négatives', () => {
    const a = analyserProduction([
      { debut: 'invalide', bonnes: 10, rebuts: 1 },
      { debut: '2026-01-01T12:00:00Z', bonnes: 10, rebuts: 1 },
      { debut: '2026-01-01T11:55:00Z', bonnes: -1, rebuts: 0 },
    ], fin);
    expect(a.minutesRecentes).toBe(0);
  });
});
