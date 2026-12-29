import { evaluerEconomie } from './economie-decisions';

const h = { coutHeureMachine: 30, coutHeureRh: 20, operateursParOperation: 2,
  penaliteHeureRetard: 50, coutReaffectation: 10, coutHeureImmobilisation: 5 };
const debut = Date.parse('2026-01-01T22:00:00Z');
const op = (operationId: string, machineId: string, debut: string, fin: string) => ({
  operationId, machineId, reference: 'OF-1', debut: `2026-01-${debut}Z`, fin: `2026-01-${fin}Z`, echeance: '2026-01-01',
});

describe('Évaluation économique', () => {
  it('compare les coûts à périmètre égal et compte le retard une seule fois par OF', () => {
    const avant = [op('a', 'm1', '01T22:00:00', '01T23:00:00'), op('b', 'm1', '01T23:00:00', '02T01:00:00')];
    const apres = [op('a', 'm1', '01T22:00:00', '01T23:00:00'), op('b', 'm2', '01T23:00:00', '02T00:00:00')];
    const r = evaluerEconomie(avant, apres, h, false, debut);
    expect(r.comparable).toBe(true);
    if (!r.comparable) return;
    expect(r.reference.heuresRetard).toBe(1);
    expect(r.reference.rh).toBe(120);
    expect(r.scenario.reaffectations).toBe(1);
    expect(r.scenario.transfert).toBe(10);
    expect(r.reference.heuresImmobilisation).toBe(3);
  });

  it('refuse une comparaison incomplète ou de périmètres différents', () => {
    const a = op('a', 'm1', '01T22:00:00', '01T23:00:00');
    expect(evaluerEconomie([a], [], h, false, debut).comparable).toBe(false);
    expect(evaluerEconomie([a], [a], h, true, debut).comparable).toBe(false);
  });
});
