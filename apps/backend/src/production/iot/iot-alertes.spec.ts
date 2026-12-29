import { analyserSnapshotMachine } from './iot-alertes';

describe('analyserSnapshotMachine', () => {
  it('signale une machine hors ligne sans calculer d’alertes de cadence', () => {
    const alertes = analyserSnapshotMachine({
      enLigne: false, etat: 'HORS_LIGNE', performance1h: 10, minutesObservees1h: 60,
      bonnes1h: 1, rebuts1h: 20, arretsJour: 8,
    });
    expect(alertes.map(a => a.code)).toEqual(['HORS_LIGNE']);
    expect(alertes[0].severite).toBe('critical');
  });

  it('n’alerte pas sur une cadence basse avant 15 minutes d’observation', () => {
    const alertes = analyserSnapshotMachine({
      enLigne: true, etat: 'MARCHE', performance1h: 12, minutesObservees1h: 8,
    });
    expect(alertes).toEqual([]);
  });

  it('déclenche les alertes de cadence, de rebut, d’arrêt répété et d’alarme avec les seuils configurés', () => {
    const alertes = analyserSnapshotMachine({
      enLigne: true, etat: 'MARCHE', alarme: 'E205', performance1h: 64,
      minutesObservees1h: 42, bonnes1h: 92, rebuts1h: 8, arretsJour: 4,
      configuration: { seuilPerformancePct: 70, seuilRebutPct: 7, seuilArretsJour: 4 },
    });
    expect(alertes.map(a => a.code)).toEqual([
      'ALARME_ACTIVE', 'CADENCE_BASSE', 'TAUX_REBUT_ELEVE', 'ARRETS_REPETES',
    ]);
    expect(alertes.find(a => a.code === 'CADENCE_BASSE')?.mesure).toBe(64);
    expect(alertes.find(a => a.code === 'TAUX_REBUT_ELEVE')?.mesure).toBe(8);
  });

  it('attend un échantillon de 10 pièces avant de signaler le taux de rebut', () => {
    const alertes = analyserSnapshotMachine({
      enLigne: true, etat: 'MARCHE', bonnes1h: 2, rebuts1h: 1,
    });
    expect(alertes).toEqual([]);
  });
});
