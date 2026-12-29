import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';

const libelles: Record<string, string> = {
  URGENTE: 'Contrôle urgent', A_VERIFIER: 'À vérifier', SUIVI: 'Suivi normal', DONNEES_INSUFFISANTES: 'Données insuffisantes',
};
const couleurs: Record<string, string> = { URGENTE: '#FCA5A5', A_VERIFIER: '#FCD34D', SUIVI: '#4ADE80', DONNEES_INSUFFISANTES: '#94A3B8' };

export default function InsightsMaintenance() {
  const [machineChoisie, setMachineChoisie] = useState('');
  const [scenario, setScenario] = useState('');
  const live = useQuery({ queryKey: ['maintenance-insights'], queryFn: () => api.get('/ai/production-insights/maintenance').then(r => r.data), refetchInterval: 30_000 });
  const machines: any[] = live.data?.machines || [];
  const id = machines.some(m => m.machineId === machineChoisie) ? machineChoisie :
    (machines.find(m => m.code === 'ROB-DEMO-001') || machines[0])?.machineId || '';
  const demo = useQuery({ queryKey: ['maintenance-scenario', scenario, id], enabled: !!scenario && !!id,
    queryFn: () => api.get('/ai/production-insights/maintenance/scenario', { params: { type: scenario, machineId: id } }).then(r => r.data) });
  const m = scenario ? demo.data : machines.find(x => x.machineId === id);
  return <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 20, background: 'rgba(14,40,55,.35)' }}>
    <h2 style={{ margin: '0 0 4px', color: '#7DD3FC', fontSize: '1.1rem' }}>Maintenance intelligente</h2>
    <div style={{ color: '#8BAABD', fontSize: '.8rem' }}>Priorité de contrôle selon les défauts, alarmes et échéances.</div>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '12px 0' }}>
      <select aria-label="Machine de maintenance" value={id} onChange={e => setMachineChoisie(e.target.value)}>
        {!machines.length && <option value="">Aucune machine</option>}
        {machines.map(x => <option key={x.machineId} value={x.machineId}>{x.code} · {x.nom}</option>)}
      </select>
      <select aria-label="Scénario de maintenance" value={scenario} onChange={e => setScenario(e.target.value)}>
        <option value="">Données de l’atelier</option><option value="NORMAL">Démo · suivi normal</option>
        <option value="DEFAUTS">Démo · défauts répétés</option><option value="ALARME">Démo · alarme active</option>
      </select>
    </div>
    {live.isError || (scenario && demo.isError) ? <div>Analyse indisponible.</div> : !id ? <div>Aucune machine disponible.</div> : !m ? <div>Chargement…</div> : <div style={{ color: '#BBD3E3', fontSize: '.85rem', display: 'grid', gap: 7 }}>
      <b style={{ color: '#C4DCF0' }}>{scenario ? `${m.machine.code} · ${m.machine.nom}` : `${m.code} · ${m.nom}`}</b>
      {!scenario && m.protocole === 'SIMULATEUR' && <span style={{ color: '#C4B5FD' }}>Données du simulateur</span>}
      {scenario && <span style={{ color: '#C4B5FD' }}>Scénario fictif · aucune intervention créée</span>}
      <b style={{ color: couleurs[m.priorite] }}>{libelles[m.priorite]}</b>
      <div>Défauts sur 7 jours · {m.mesures.defauts7j} · période précédente · {m.mesures.defautsPrecedents}</div>
      {m.raisons.map((r: any, i: number) => <div key={i} style={{ borderLeft: '2px solid #39718B', paddingLeft: 9 }}><b>{r.constat}</b><div>{r.verification}</div></div>)}
    </div>}
    <div style={{ color: '#7898AC', fontSize: '.74rem', marginTop: 10 }}>Priorité indicative de contrôle. Une panne future ne peut pas être prédite avec ces seuls signaux.</div>
  </section>;
}
