export interface HypothesesEconomiques {
  coutHeureMachine: number;
  coutHeureRh: number;
  operateursParOperation: number;
  penaliteHeureRetard: number;
  coutReaffectation: number;
  coutHeureImmobilisation: number;
}

interface OperationChiffree {
  operationId: string;
  reference: string;
  machineId: string;
  debut: string;
  fin: string;
  echeance: string | null;
}

/** Estimation sur les mêmes opérations dans les deux scénarios, sans écriture ERP. */
export function evaluerEconomie(
  maintien: OperationChiffree[], proposition: OperationChiffree[], h: HypothesesEconomiques,
  incomplet: boolean, debutPlanning: number,
) {
  const avant = new Map(maintien.map(o => [o.operationId, o]));
  const comparables = !incomplet && maintien.length > 0 && avant.size === maintien.length &&
    new Set(proposition.map(o => o.operationId)).size === avant.size && proposition.length === avant.size &&
    proposition.every(o => avant.has(o.operationId));
  if (!comparables) return { comparable: false as const, raison: 'Les scénarios ne couvrent pas les mêmes opérations ou le périmètre est incomplet.' };

  const mesurer = (ops: OperationChiffree[], compterReaffectations: boolean) => {
    const heures = ops.reduce((s, o) => s + (Date.parse(o.fin) - Date.parse(o.debut)) / 3_600_000, 0);
    const retards = new Map<string, number>();
    let sansEcheance = 0;
    for (const o of ops) {
      if (!o.echeance) { sansEcheance++; continue; }
      const limite = Date.parse(`${o.echeance.slice(0, 10)}T23:59:59Z`);
      const retard = Math.max(0, (Date.parse(o.fin) - limite) / 3_600_000);
      retards.set(o.reference, Math.max(retards.get(o.reference) || 0, retard));
    }
    const heuresRetard = [...retards.values()].reduce((s, n) => s + n, 0);
    const reaffectations = compterReaffectations ? ops.filter(o => avant.get(o.operationId)?.machineId !== o.machineId).length : 0;
    const machine = heures * h.coutHeureMachine;
    const rh = heures * h.operateursParOperation * h.coutHeureRh;
    const retard = heuresRetard * h.penaliteHeureRetard;
    const transfert = reaffectations * h.coutReaffectation;
    const heuresImmobilisation = Math.max(0, ...ops.map(o => (Date.parse(o.fin) - debutPlanning) / 3_600_000));
    const immobilisation = heuresImmobilisation * h.coutHeureImmobilisation;
    const arrondir = (n: number) => Math.round(n * 100) / 100;
    return { heures: arrondir(heures), heuresRetard: arrondir(heuresRetard), sansEcheance,
      reaffectations, machine: arrondir(machine), rh: arrondir(rh), retard: arrondir(retard),
      heuresImmobilisation: arrondir(heuresImmobilisation), immobilisation: arrondir(immobilisation),
      transfert: arrondir(transfert), total: arrondir(machine + rh + retard + transfert + immobilisation) };
  };
  const reference = mesurer(maintien, false);
  const scenario = mesurer(proposition, true);
  return { comparable: true as const, reference, scenario,
    ecartEstime: Math.round((reference.total - scenario.total) * 100) / 100 };
}
