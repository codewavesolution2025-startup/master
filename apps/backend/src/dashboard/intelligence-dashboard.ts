export interface ConseilDashboard {
  id: string; domaine: 'MAINTENANCE' | 'PRODUCTION' | 'QUALITE'; niveau: 'URGENT' | 'A_VERIFIER';
  titre: string; objet: string; constat: string; action: string; chemin: string; simule: boolean;
}

/** Regroupe les signaux existants et conserve leur provenance. */
export function construireConseils(maintenance: any[], production: any[], qualite: any[], demo = false): ConseilDashboard[] {
  const conseils: ConseilDashboard[] = [];
  for (const m of maintenance) {
    if (!demo && m.protocole === 'SIMULATEUR') continue;
    if (!['URGENTE', 'A_VERIFIER'].includes(m.priorite)) continue;
    const raison = m.raisons?.[0];
    if (!raison) continue;
    conseils.push({ id: `maintenance-${m.machineId}`, domaine: 'MAINTENANCE', niveau: m.priorite === 'URGENTE' ? 'URGENT' : 'A_VERIFIER',
      titre: 'Contrôle maintenance', objet: m.code, constat: raison.constat, action: raison.verification,
      chemin: '/production/supervision', simule: demo });
  }
  for (const m of production) {
    if ((!demo && m.protocole === 'SIMULATEUR') || !m.enLigne) continue;
    for (const s of m.signaux || []) conseils.push({ id: `production-${m.machineId}-${s.type}`, domaine: 'PRODUCTION', niveau: 'A_VERIFIER',
      titre: s.type === 'CADENCE_EN_BAISSE' ? 'Baisse de cadence' : 'Hausse des rebuts', objet: [m.code, m.ofReference].filter(Boolean).join(' · '),
      constat: `${s.observation} ${s.reference} → ${s.recent} ${s.unite}.`, action: s.action,
      chemin: '/production/supervision', simule: demo });
  }
  for (const q of qualite) {
    if (!['HORS_TOLERANCE', 'DERIVE'].includes(q.niveau)) continue;
    conseils.push({ id: `qualite-${q.critereId}-${q.machine || ''}`, domaine: 'QUALITE', niveau: q.niveau === 'HORS_TOLERANCE' ? 'URGENT' : 'A_VERIFIER',
      titre: q.niveau === 'HORS_TOLERANCE' ? 'Mesure hors tolérance' : 'Dérive qualité possible',
      objet: [q.machine, q.libelle].filter(Boolean).join(' · '),
      constat: `Dernière mesure ${q.dernier} ${q.unite || ''} · tolérance ${q.min}–${q.max}.`, action: q.action,
      chemin: '/qualite/derive', simule: demo });
  }
  return conseils.sort((a, b) => Number(b.niveau === 'URGENT') - Number(a.niveau === 'URGENT') || a.domaine.localeCompare(b.domaine));
}
