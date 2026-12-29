import { OperationPlan, RessourcePlan } from './ordonnancement';
import { comparerReplanification } from './replanifier';

const instant = Date.parse('2026-01-01T08:00:00Z');
const ressources: RessourcePlan[] = [
  { id: 'r1', code: 'R1', posteId: 'p', disponible: true, simulee: false },
  { id: 'r2', code: 'R2', posteId: 'p', disponible: true, simulee: false },
];
const operation: OperationPlan = { id: 'a', ofId: 'of1', reference: 'OF1', numero: 10, libelle: 'Prise',
  posteId: 'p', machineId: 'r1', statut: 'A_FAIRE', dureeMin: 60, dureeRestanteMin: 60,
  priorite: 1, echeance: null, predecesseurs: null };

describe('replanification après incident', () => {
  it('réaffecte une opération non démarrée à une machine compatible', () => {
    const r = comparerReplanification([operation], ressources, instant, 8, 'r1', 90);
    expect(r.maintien.minutesJusquaFin).toBe(150);
    expect(r.replanifie.minutesJusquaFin).toBe(60);
    expect(r.changements[0]).toMatchObject({ machineId: 'r2', debut: '2026-01-01T08:00:00.000Z' });
    expect(r.changements[0].avant?.machineId).toBe('r1');
    expect(operation.machineId).toBe('r1');
  });
  it('attend la fin de l’incident si aucune autre machine n’est compatible', () => {
    const r = comparerReplanification([operation], [ressources[0]], instant, 8, 'r1', 90);
    expect(r.changements[0].debut).toBe('2026-01-01T09:30:00.000Z');
  });
  it('signale les opérations bloquées lorsque la capacité manque', () => {
    const r = comparerReplanification([operation], [ressources[0]], instant, 8, 'r1', 480);
    expect(r.bloquees).toHaveLength(1);
    expect(r.replanifie.nonPlanifiees).toBe(1);
  });
  it('respecte les précédences après réaffectation', () => {
    const suite = { ...operation, id: 'b', numero: 20, machineId: null };
    const r = comparerReplanification([operation, suite], ressources, instant, 8, 'r1', 90);
    expect(r.changements[1].debut >= r.changements[0].fin).toBe(true);
  });
});
