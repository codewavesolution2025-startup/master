import { OperationPlan, proposerPlanning, RessourcePlan } from './ordonnancement';

const now = Date.parse('2026-01-01T08:00:00Z');
const machine: RessourcePlan = { id: 'm', code: 'R1', posteId: 'p', disponible: true, simulee: false };
const op = (id: string, numero: number, extra: Partial<OperationPlan> = {}): OperationPlan => ({
  id, ofId: 'of', reference: 'OF1', numero, libelle: id, posteId: 'p', machineId: null,
  statut: 'A_FAIRE', dureeMin: 30, dureeRestanteMin: 30, priorite: 2, echeance: '2026-01-01', predecesseurs: null, ...extra,
});

describe('ordonnancement proposé', () => {
  it('respecte les précédences et évite les chevauchements', () => {
    const r = proposerPlanning([op('b', 20), op('a', 10)], [machine], now, 8);
    expect(r.propositions.map(p => p.operationId)).toEqual(['a', 'b']);
    expect(r.propositions[1].debut).toBe(r.propositions[0].fin);
  });
  it('écarte une machine en maintenance et explique le blocage', () => {
    const r = proposerPlanning([op('a', 10)], [{ ...machine, disponible: false, motif: 'Maintenance' }], now, 8);
    expect(r.propositions).toHaveLength(0);
    expect(r.bloquees[0].raison).toContain('Maintenance');
  });
  it('réserve la machine occupée et tient compte des échéances', () => {
    const r = proposerPlanning([op('a', 10, { statut: 'EN_COURS' }), op('b', 20, { echeance: '2025-12-31' })], [machine], now, 8);
    expect(r.propositions[0].debut).toBe('2026-01-01T08:30:00.000Z');
    expect(r.propositions[0].retard).toBe(true);
  });
  it('bloque les dépendances inconnues et les durées manquantes', () => {
    const r = proposerPlanning([op('a', 10, { predecesseurs: [99] }), op('b', 20, { ofId: 'of2', dureeMin: 0 })], [machine], now, 8);
    expect(r.bloquees).toHaveLength(2);
  });
  it('respecte l’horizon et la machine imposée', () => {
    const r = proposerPlanning([op('a', 10, { machineId: 'autre' }), op('b', 20, { ofId: 'of2', dureeMin: 600 })], [machine], now, 8);
    expect(r.propositions).toHaveLength(0);
    expect(r.bloquees).toHaveLength(2);
  });
  it('attend une plage continue assez longue', () => {
    const r = proposerPlanning([op('a', 10)], [{ ...machine, plages: [
      { debut: now, fin: now + 10 * 60_000 }, { debut: now + 60 * 60_000, fin: now + 120 * 60_000 },
    ] }], now, 8);
    expect(r.propositions[0].debut).toBe('2026-01-01T09:00:00.000Z');
  });
});
