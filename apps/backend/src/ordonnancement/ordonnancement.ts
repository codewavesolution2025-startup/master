export interface RessourcePlan {
  id: string; code: string; posteId: string; disponible: boolean; motif?: string; simulee: boolean;
  plages?: { debut: number; fin: number }[];
}
export interface OperationPlan {
  id: string; ofId: string; reference: string; numero: number; libelle: string; posteId: string;
  machineId: string | null; statut: string; dureeMin: number; dureeRestanteMin: number;
  priorite: number; echeance: string | null; predecesseurs: number[] | null;
}
export interface PropositionPlan {
  operationId: string; reference: string; numero: number; libelle: string; machine: string;
  machineId: string; simulee: boolean; debut: string; fin: string; echeance: string | null; retard: boolean;
}

/** Ordonnancement glouton à capacité machine unitaire, avec précédences conservatrices. */
export function proposerPlanning(operations: OperationPlan[], ressources: RessourcePlan[], maintenant: number, horizonHeures: number) {
  const limite = maintenant + horizonHeures * 3_600_000;
  const libres = new Map(ressources.map(r => [r.id, maintenant]));
  const fins = new Map<string, number>();
  const parOf = new Map<string, OperationPlan[]>();
  for (const o of operations) parOf.set(o.ofId, [...(parOf.get(o.ofId) || []), o]);
  const bloquees: { operationId: string; reference: string; numero: number; raison: string }[] = [];
  const propositions: PropositionPlan[] = [];
  const candidats = operations.filter(o => o.statut === 'A_FAIRE');
  const ressourcesPossibles = (o: OperationPlan) => ressources.filter(r => r.posteId === o.posteId && (!o.machineId || r.id === o.machineId));
  for (const o of operations) {
    if (o.statut === 'TERMINEE') fins.set(o.id, maintenant);
    if (o.statut === 'EN_COURS' || o.statut === 'SUSPENDUE') {
      const dureeConnue = Number.isFinite(o.dureeMin) && o.dureeMin > 0;
      const fin = dureeConnue ? maintenant + Math.max(1, o.dureeRestanteMin) * 60_000 : limite;
      // Une opération suspendue garde sa capacité jusqu’à examen du planning.
      const reserve = o.statut === 'SUSPENDUE' ? limite : fin;
      if (o.statut === 'EN_COURS' && dureeConnue) fins.set(o.id, fin);
      for (const r of ressourcesPossibles(o)) libres.set(r.id, Math.max(libres.get(r.id) || maintenant, reserve));
    }
  }
  candidats.sort((a, b) => a.priorite - b.priorite || (a.echeance || '9999').localeCompare(b.echeance || '9999') || a.numero - b.numero || a.id.localeCompare(b.id));
  const attente = [...candidats];
  const deps = (o: OperationPlan) => {
    const autres = (parOf.get(o.ofId) || []).filter(x => x.id !== o.id);
    const numeros = o.predecesseurs?.length ? o.predecesseurs : autres.filter(x => x.numero < o.numero).map(x => x.numero);
    return numeros.map(n => autres.find(x => x.numero === n));
  };
  while (attente.length) {
    const index = attente.findIndex(o => deps(o).every(d => d && fins.has(d.id)));
    if (index < 0) break;
    const [o] = attente.splice(index, 1);
    const possibles = ressourcesPossibles(o);
    const disponibles = possibles.filter(r => r.disponible);
    const bloquer = (raison: string) => bloquees.push({ operationId: o.id, reference: o.reference, numero: o.numero, raison });
    if (!(o.dureeMin > 0) || !Number.isFinite(o.dureeMin)) { bloquer('Durée prévue manquante.'); continue; }
    if (!disponibles.length) { bloquer(possibles.length ? possibles.map(r => r.motif || `${r.code} indisponible`).join(' · ') : 'Aucune machine compatible au poste.'); continue; }
    const debutPrecedent = Math.max(maintenant, ...deps(o).map(d => fins.get(d!.id) || maintenant));
    const choix = disponibles.map(r => {
      const auPlusTot = Math.max(debutPrecedent, libres.get(r.id) || maintenant);
      const duree = o.dureeMin * 60_000;
      const plage = r.plages?.find(p => Math.max(auPlusTot, p.debut) + duree <= p.fin);
      return { r, debut: r.plages ? (plage ? Math.max(auPlusTot, plage.debut) : Infinity) : auPlusTot };
    })
      .sort((a, b) => a.debut - b.debut || a.r.code.localeCompare(b.r.code))[0];
    if (!Number.isFinite(choix.debut)) { bloquer('Aucune plage continue disponible dans le calendrier du poste.'); continue; }
    const fin = choix.debut + o.dureeMin * 60_000;
    if (fin > limite) { bloquer('Capacité insuffisante dans l’horizon choisi.'); continue; }
    libres.set(choix.r.id, fin); fins.set(o.id, fin);
    const dateEcheance = o.echeance ? new Date(`${o.echeance.slice(0, 10)}T23:59:59Z`).getTime() : null;
    propositions.push({ operationId: o.id, reference: o.reference, numero: o.numero, libelle: o.libelle,
      machine: choix.r.code, machineId: choix.r.id, simulee: choix.r.simulee, debut: new Date(choix.debut).toISOString(),
      fin: new Date(fin).toISOString(), echeance: o.echeance, retard: dateEcheance != null && fin > dateEcheance });
  }
  for (const o of attente) bloquees.push({ operationId: o.id, reference: o.reference, numero: o.numero,
    raison: 'Prédécesseur non terminé, bloqué ou absent.' });
  return { propositions, bloquees };
}
