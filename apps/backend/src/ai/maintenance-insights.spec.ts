import { analyserMaintenance, EtatMaintenance } from './maintenance-insights';

const base: EtatMaintenance = { defauts7j: 0, defautsPrecedents: 0, minutesObservation: 14 * 1440,
  echeancesDepassees: 0, interventionEnCours: false, alarmeActive: false, enLigne: true };

describe('priorité de maintenance', () => {
  it('signale une alarme active et en donne la raison', () => {
    expect(analyserMaintenance({ ...base, alarmeActive: true }).priorite).toBe('URGENTE');
  });
  it('signale les défauts répétés et les échéances dépassées', () => {
    const r = analyserMaintenance({ ...base, defauts7j: 5, echeancesDepassees: 1 });
    expect(r.priorite).toBe('A_VERIFIER');
    expect(r.raisons.length).toBeGreaterThan(1);
  });
  it('ne conclut pas avec un historique insuffisant', () => {
    expect(analyserMaintenance({ ...base, minutesObservation: 20, defauts7j: 3 }).priorite).toBe('DONNEES_INSUFFISANTES');
  });
  it('ne traite pas une ancienne alarme hors ligne comme active', () => {
    expect(analyserMaintenance({ ...base, enLigne: false, alarmeActive: true }).priorite).toBe('DONNEES_INSUFFISANTES');
  });
  it('signale une hausse sur deux périodes observées', () => {
    expect(analyserMaintenance({ ...base, defauts7j: 2, defautsPrecedents: 1 }).priorite).toBe('A_VERIFIER');
  });
});
