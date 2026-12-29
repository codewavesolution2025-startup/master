import { construireConseils } from './intelligence-dashboard';

describe('conseils du tableau de bord', () => {
  it('priorise les alarmes et les mesures hors tolérance avec une action', () => {
    const r = construireConseils([{ machineId: 'm', code: 'R1', priorite: 'URGENTE', raisons: [{ constat: 'Alarme', verification: 'Examiner' }] }],
      [{ machineId: 'm', code: 'R1', enLigne: true, signaux: [{ type: 'CADENCE_EN_BAISSE', observation: 'Baisse', reference: 100, recent: 70, unite: 'pièces/h', action: 'Vérifier' }] }],
      [{ critereId: 'c', libelle: 'Diamètre', niveau: 'HORS_TOLERANCE', dernier: 12, min: 9, max: 11, action: 'Contrôler' }]);
    expect(r).toHaveLength(3);
    expect(r.slice(0, 2).every(c => c.niveau === 'URGENT')).toBe(true);
    expect(r.every(c => c.action && c.chemin.startsWith('/'))).toBe(true);
  });
  it('exclut les machines simulées du suivi réel et les signaux hors ligne', () => {
    const r = construireConseils([{ protocole: 'SIMULATEUR', priorite: 'URGENTE' }],
      [{ enLigne: false, signaux: [{ type: 'CADENCE_EN_BAISSE' }] }, { protocole: 'SIMULATEUR', enLigne: true, signaux: [{}] }], []);
    expect(r).toEqual([]);
  });
});
