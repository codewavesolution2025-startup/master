import { useState } from 'react';
import { useInsightsProduction } from '../../hooks/useIot';

const nombre = (n: number) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

function Analyse({ analyse }: { analyse: any }) {
  return <div style={{ display: 'grid', gap: 7, fontSize: '0.83rem', color: '#BBD3E3' }}>
    {analyse.statut === 'HISTORIQUE_INSUFFISANT'
      ? <div>Historique insuffisant pour comparer les tendances ({analyse.minutesReference} min de référence, {analyse.minutesRecentes} min récentes avec comptage).</div>
      : analyse.signaux.length ? analyse.signaux.map((s: any) => <div key={s.type} style={{ borderLeft: '3px solid #FBBF24', padding: '6px 10px', background: 'rgba(251,191,36,.07)' }}>
        <b style={{ color: '#FCD34D' }}>{s.observation}</b>
        <div>Référence {nombre(s.reference)} {s.unite} · récent {nombre(s.recent)} {s.unite}</div>
        <div>À vérifier · {s.action}</div>
      </div>) : <div style={{ color: '#4ADE80' }}>Aucune dérive détectée sur les intervalles comparables.</div>}
    {analyse.cadenceReference != null && <div style={{ color: '#8BAABD' }}>
      Cadence {nombre(analyse.cadenceReference)} → {nombre(analyse.cadenceRecente)} pièces/h · Rebut {nombre(analyse.rebutReferencePct)} → {nombre(analyse.rebutRecentPct)} %
    </div>}
    {analyse.heuresRestantes != null && <div>Fin estimée à cadence constante · <b>{nombre(analyse.heuresRestantes)} h</b> restantes</div>}
  </div>;
}

export default function InsightsProduction() {
  const [scenario, setScenario] = useState('');
  const [choixMachine, setChoixMachine] = useState('');
  const live = useInsightsProduction();
  const machines: any[] = live.data?.machines || [];
  const machineId = machines.some(m => m.machineId === choixMachine) ? choixMachine :
    (machines.find(m => m.code === 'ROB-DEMO-001') || machines.find(m => m.protocole === 'SIMULATEUR') || machines[0])?.machineId || '';
  const demo = useInsightsProduction(scenario || undefined, scenario ? machineId : undefined);
  return <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 20, background: 'rgba(14,40,55,.35)' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
      <div><h2 style={{ margin: 0, color: '#7DD3FC', fontSize: '1.1rem' }}>Intelligence de production</h2>
        <div style={{ color: '#8BAABD', fontSize: '.8rem', marginTop: 4 }}>Analyse statistique · 60 min de référence et 15 min récentes</div></div>
      <select aria-label="Scénario d’analyse" value={scenario} onChange={e => setScenario(e.target.value)} style={{ background: '#142634', color: '#C4DCF0', border: '1px solid #28546A', borderRadius: 6, padding: 8 }}>
        <option value="">Données de l’atelier</option><option value="NORMAL">Démo · fonctionnement normal</option>
        <option value="CADENCE">Démo · baisse de cadence</option><option value="REBUT">Démo · hausse des rebuts</option>
      </select>
    </div>
    {scenario && <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <label htmlFor="machine-scenario" style={{ color: '#C4DCF0' }}>Machine du scénario</label>
      <select id="machine-scenario" value={machineId} onChange={e => setChoixMachine(e.target.value)} style={{ background: '#142634', color: '#C4DCF0', border: '1px solid #28546A', borderRadius: 6, padding: 8 }}>
        {!machines.length && <option value="">Aucune machine disponible</option>}
        {machines.map(m => <option key={m.machineId} value={m.machineId}>{m.code} · {m.nom}</option>)}
      </select>
    </div>}
    <div style={{ marginTop: 12, display: 'grid', gap: 12 }}>
      {live.isLoading ? <div>Analyse en cours…</div> : live.isError ? <div style={{ color: '#FCA5A5' }}>Analyse indisponible. Réessayez.</div> : scenario && !machineId ? <div>Aucune machine disponible pour ce site.</div> : scenario && demo.isError ? <div>Scénario indisponible.</div> : scenario && (!demo.data?.analyse || demo.isFetching && demo.data?.machine?.id !== machineId) ? <div>Chargement du scénario…</div> : scenario && demo.data?.analyse ? <>
        <div style={{ color: '#C4B5FD' }}><b>{demo.data.machine.code} · {demo.data.machine.nom}</b> · Site {demo.data.machine.siteCode}<br />Mesures fictives pour ce scénario · reste fictif {demo.data.resteFictif} pièces · aucune donnée de production modifiée</div><Analyse analyse={demo.data.analyse} />
      </> : live.data?.machines?.length ? live.data.machines.map((m: any) => <div key={m.machineId}>
        <div style={{ fontWeight: 700, color: '#C4DCF0', marginBottom: 5 }}>{m.code} · {m.nom}{m.protocole === 'SIMULATEUR' ? ' · Simulé' : ''}{m.ofReference ? ` · ${m.ofReference}` : ''}</div>
        <Analyse analyse={m} />
      </div>) : <div>Aucune machine disponible pour ce site.</div>}
    </div>
    <div style={{ color: '#7898AC', fontSize: '.74rem', marginTop: 10 }}>Les recommandations sont indicatives. Les intervalles sans comptage sont exclus. L’estimation suppose une cadence stable.</div>
  </section>;
}
