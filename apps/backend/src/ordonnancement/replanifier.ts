import { OperationPlan, proposerPlanning, RessourcePlan, PropositionPlan } from './ordonnancement';

export function comparerReplanification(operations: OperationPlan[], ressources: RessourcePlan[], instant: number,
  heures: number, machineId: string, dureeMinutes: number, debutIncident = instant) {
  const finIncident = debutIncident + dureeMinutes * 60_000;
  const reference = proposerPlanning(operations, ressources, instant, heures);
  const apresIncident = ressources.map(r => r.id !== machineId ? r : { ...r,
    plages: (r.plages || [{ debut: instant, fin: instant + heures * 3_600_000 }])
      .map(p => ({ debut: Math.max(p.debut, finIncident), fin: p.fin })).filter(p => p.fin > p.debut) });
  const affectations = new Map(reference.propositions.map(p => [p.operationId, p.machineId]));
  const maintien = proposerPlanning(operations.map(o => ({ ...o, machineId: affectations.get(o.id) || o.machineId })),
    apresIncident, instant, heures);
  // Les opérations non démarrées de la machine touchée peuvent changer de machine compatible.
  const replanifie = proposerPlanning(operations.map(o => o.statut === 'A_FAIRE' && o.machineId === machineId
    ? { ...o, machineId: null } : o), apresIncident, instant, heures);
  const mesures = (p: { propositions: PropositionPlan[]; bloquees: unknown[] }) => ({
    planifiees: p.propositions.length, nonPlanifiees: p.bloquees.length,
    retards: p.propositions.filter(x => x.retard).length,
    minutesJusquaFin: Math.round(Math.max(0, ...p.propositions.map(x => (new Date(x.fin).getTime() - instant) / 60_000))),
    minutesRetard: Math.round(p.propositions.reduce((total, x) => total + (x.echeance
      ? Math.max(0, (new Date(x.fin).getTime() - new Date(`${x.echeance.slice(0, 10)}T23:59:59Z`).getTime()) / 60_000) : 0), 0)),
  });
  const avant = new Map(maintien.propositions.map(p => [p.operationId, p]));
  const changements = replanifie.propositions.map(p => ({ ...p, avant: avant.get(p.operationId) || null,
    modifiee: !avant.has(p.operationId) || avant.get(p.operationId)!.machineId !== p.machineId || avant.get(p.operationId)!.debut !== p.debut }));
  return { finIncident: new Date(finIncident).toISOString(), maintien: mesures(maintien), replanifie: mesures(replanifie),
    changements, bloquees: replanifie.bloquees, affectationsConservees: maintien.propositions };
}
