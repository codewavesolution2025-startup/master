import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import api from '../services/api';
import './intelligence-dashboard.css';

const domaines: Record<string, string> = { MAINTENANCE: 'Maintenance', PRODUCTION: 'Production', QUALITE: 'Qualité' };

export default function IntelligenceDashboard() {
  const [source, setSource] = useState('live');
  const demo = source === 'demo';
  const [siteId, setSiteId] = useState('');
  const [filtre, setFiltre] = useState('TOUS');
  const analyse = useQuery({ queryKey: ['dashboard-intelligence', source, demo ? '' : siteId],
    queryFn: () => api.get(demo ? '/dashboard/intelligence/demo' : '/dashboard/intelligence',
      { params: { ...(!demo && siteId ? { siteId } : {}), ...(source === 'simulation' ? { simulation: 'true' } : {}) } }).then(r => r.data), refetchInterval: demo ? false : 60_000 });
  const d = analyse.data;
  const disponibles: any[] = (d?.conseils || []).filter((c: any) => filtre === 'TOUS' || c.domaine === filtre);
  const conseils = [...disponibles].sort((a, b) => Number(b.niveau === 'URGENT') - Number(a.niveau === 'URGENT')).slice(0, 8);
  return <section className="intel-dashboard" aria-label="Intelligence et aide à la décision">
    <div className="intel-header"><div><div className="intel-eyebrow">SMART MANUFACTURING</div>
      <h2>Intelligence & aide à la décision</h2><p>Signaux prioritaires et actions proposées pour l’atelier.</p></div>
      <div className="intel-controls"><select aria-label="Source des analyses" value={source}
        onChange={e => { setSource(e.target.value); setSiteId(''); setFiltre('TOUS'); }}>
        <option value="live">Données ERP réelles</option><option value="simulation">Simulateur atelier</option><option value="demo">Démonstration fictive</option></select>
        {!demo && !!d?.sites?.length && <select aria-label="Site analysé" value={siteId || d.site?.id || ''}
          onChange={e => { setSiteId(e.target.value); setFiltre('TOUS'); }}>
          {d.sites.map((s: any) => <option key={s.id} value={s.id}>{s.code} · {s.nom}</option>)}</select>}
        <button onClick={() => analyse.refetch()} disabled={analyse.isFetching}>Actualiser</button></div></div>
    {analyse.isLoading && <p>Analyse en cours…</p>}
    {analyse.isError && <p className="intel-warning">Analyse indisponible. Réessayez ou ouvrez la démonstration.</p>}
    {d && <>
      <div className="intel-meta">{demo ? 'Scénario fictif · aucune donnée modifiée' : `Site ${d.site?.code || '—'} · ${source === 'simulation' ? 'données simulées' : 'données ERP réelles'}`} · Calcul à {new Date(d.calculeLe).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</div>
      <div className="intel-stats">
        <div><span>Signaux à examiner</span><strong>{d.total}</strong></div>
        <div><span>Priorité urgente</span><strong style={{ color: d.urgents ? '#F87171' : '#4ADE80' }}>{d.urgents}</strong></div>
        <div><span>Machines suivies</span><strong>{d.machinesSuivies}</strong></div>
        <div><span>Séries qualité</span><strong>{d.seriesQualite}</strong></div>
      </div>
      {!!d.indisponibles?.length && <p className="intel-warning">Analyse partielle · {d.indisponibles.join(', ')} indisponible(s).</p>}
      {d.qualiteTronquee && <p className="intel-warning">Les données qualité analysées sont limitées.</p>}
      <div className="intel-filters">{['TOUS', 'MAINTENANCE', 'PRODUCTION', 'QUALITE'].map(f => <button key={f}
        aria-pressed={filtre === f} onClick={() => setFiltre(f)}>{f === 'TOUS' ? 'Tous' : domaines[f]}</button>)}</div>
      <div className="intel-list">{conseils.map(c => <article key={c.id} className={'intel-card ' + (c.niveau === 'URGENT' ? 'intel-urgent' : '')}>
        <div className="intel-tags"><span>{domaines[c.domaine]}</span><b>{c.niveau === 'URGENT' ? 'Urgent' : 'À vérifier'}</b></div>
        <h3>{c.titre}</h3><div className="intel-object">{c.objet}</div><p>{c.constat}</p>
        <p className="intel-action"><b>Action proposée</b> · {c.action}</p>
        <Link to={c.chemin}>Ouvrir le suivi →</Link>
      </article>)}</div>
      {!conseils.length && <p>{d.total ? 'Aucun signal affiché pour ce filtre.' : 'Aucun signal prioritaire dans les données disponibles.'} {!demo && <button onClick={() => { setSource('demo'); setSiteId(''); }}>Voir la démonstration</button>}</p>}
      {(d.total > 8 || disponibles.length > 8) && <p className="intel-meta">Jusqu’à huit signaux affichés. Utilisez les filtres par domaine.</p>}
    </>}
    <div className="intel-foot">Analyse statistique et règles de priorité · recommandations à vérifier par un responsable.</div>
  </section>;
}
