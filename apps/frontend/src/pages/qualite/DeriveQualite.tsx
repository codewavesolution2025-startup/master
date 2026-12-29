import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { useAuth } from '../../store/auth.context';
import { useSites } from '../../hooks/useReferentiels';

const noms: Record<string, string> = { HORS_TOLERANCE: 'Hors tolérance', DERIVE: 'Dérive possible', STABLE: 'Sans signal de dérive', DONNEES_INSUFFISANTES: 'Données insuffisantes' };
const couleurs: Record<string, string> = { HORS_TOLERANCE: '#F87171', DERIVE: '#FBBF24', STABLE: '#4ADE80', DONNEES_INSUFFISANTES: '#94A3B8' };
const fmt = (n: number) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 4 });

function Courbe({ serie: s }: { serie: any }) {
  const valeurs = [...s.points.map((p: any) => p.valeur), s.min, s.max, s.projection];
  const bas = Math.min(...valeurs), haut = Math.max(...valeurs), marge = (haut - bas) * 0.12 || 1;
  const y = (v: number) => 190 - (v - bas + marge) / (haut - bas + 2 * marge) * 170;
  const x = (i: number) => 75 + i / Math.max(1, s.points.length + 2) * 490;
  const ligne = s.points.map((p: any, i: number) => `${x(i)},${y(p.valeur)}`).join(' ');
  return <svg viewBox="0 0 640 220" role="img" aria-label="Évolution des mesures et limites de tolérance" style={{ width: '100%', maxWidth: 850 }}>
    <rect x="75" y={y(s.max)} width="490" height={y(s.min) - y(s.max)} fill="#164E45" opacity="0.45" />
    {[s.min, s.max].map((v: number) => <g key={v}><line x1="75" x2="565" y1={y(v)} y2={y(v)} stroke="#94A3B8" strokeDasharray="5 4" />
      <text x="68" y={y(v) + 4} textAnchor="end" fill="#A9BDCC" fontSize="12">{fmt(v)}</text></g>)}
    <polyline points={ligne} fill="none" stroke="#38BDF8" strokeWidth="3" />
    {s.points.map((p: any, i: number) => <circle key={p.controleId} cx={x(i)} cy={y(p.valeur)} r="4" fill="#7DD3FC"><title>{p.reference || ''} · {fmt(p.valeur)}</title></circle>)}
    {s.points.length >= 5 && <><line x1={x(s.points.length - 1)} y1={y(s.dernier)} x2={x(s.points.length + 2)} y2={y(s.projection)} stroke="#FBBF24" strokeWidth="2" strokeDasharray="6 4" />
      <circle cx={x(s.points.length + 2)} cy={y(s.projection)} r="4" fill="#FBBF24" /></>}
    <text x="75" y="213" fill="#A9BDCC" fontSize="12">Contrôles observés</text><text x="565" y="213" textAnchor="end" fill="#FBBF24" fontSize="12">Projection +3 contrôles</text>
  </svg>;
}

export default function DeriveQualitePage() {
  const { user } = useAuth();
  const sites = useSites();
  const [siteChoisi, setSiteChoisi] = useState('');
  const siteId = siteChoisi || user?.siteId || (sites.data || []).find((s: any) => s.actif)?.id || '';
  const [demo, setDemo] = useState(true);
  const query = useQuery({ queryKey: ['derive-qualite', demo, demo ? '' : siteId], enabled: demo || !!siteId,
    queryFn: () => api.get(demo ? '/qualite/derive/demo' : '/qualite/derive', { params: demo ? {} : { siteId } }).then(r => r.data) });
  const series: any[] = [...(query.data?.series || [])].sort((a, b) => {
    const ordre: Record<string, number> = { HORS_TOLERANCE: 0, DERIVE: 1, DONNEES_INSUFFISANTES: 2, STABLE: 3 };
    return ordre[a.niveau] - ordre[b.niveau];
  });
  return <div className="page"><div className="page-header"><div><h1 className="page-title">Détection des dérives qualité</h1>
    <p className="page-subtitle">Repérer les évolutions des mesures avant un dépassement de tolérance.</p></div></div>
    <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'end' }}>
        <label>Source<br /><select value={demo ? 'demo' : 'erp'} onChange={e => setDemo(e.target.value === 'demo')}>
          <option value="demo">Scénario fictif</option><option value="erp">Données ERP</option></select></label>
        {!demo && <label>Site<br /><select value={siteId} disabled={user?.role !== 'ADMIN'} onChange={e => setSiteChoisi(e.target.value)}>
          {!siteId && <option value="">Sélectionner</option>}{(sites.data || []).filter((s: any) => s.actif).map((s: any) => <option key={s.id} value={s.id}>{s.code} · {s.nom}</option>)}</select></label>}
        <button onClick={() => query.refetch()} disabled={query.isFetching || (!demo && !siteId)}>Actualiser</button>
      </div>
      <p style={{ color: '#8BAABD' }}>{demo ? 'Mesures fictives du robot DEMO-ROBOT-01.' : 'Derniers contrôles finalisés du site, regroupés par critère et machine renseignée.'} Analyse indicative sur 20 contrôles au maximum.</p>
    </section>
    {query.isLoading && <p>Analyse en cours…</p>}
    {query.isError && <p style={{ color: '#F87171' }}>Analyse indisponible. Vérifiez la connexion au serveur.</p>}
    {query.data?.tronque && <p style={{ color: '#FBBF24' }}>Résultats limités à 5 000 mesures. Une partie des séries peut être incomplète.</p>}
    {query.isSuccess && !series.length && <p>Aucune série exploitable. Des mesures finalisées et des tolérances numériques sont nécessaires.</p>}
    {series.map(s => <section key={`${s.critereId}:${s.machine || ''}`} style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <h2>{s.libelle} {s.unite && `· ${s.unite}`}</h2>
      <p style={{ color: couleurs[s.niveau] }}><b>{noms[s.niveau]}</b> · {s.machine || 'Machine non renseignée'} · {s.points.length} contrôle(s)</p>
      <Courbe serie={s} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}><span>Tolérance {fmt(s.min)} à {fmt(s.max)}</span>
        <span>Dernière mesure {fmt(s.dernier)}</span><span>Projection {s.points.length >= 5 ? fmt(s.projection) : 'indisponible'}</span>
        <span>R² {fmt(s.r2)}</span></div>
      <p style={{ color: '#7DD3FC' }}>{s.action}</p>
      <details><summary>Voir les mesures</summary>{s.points.map((p: any) => <div key={p.controleId}>{new Date(p.date).toLocaleDateString('fr-FR')} · {p.reference || 'Contrôle'} · {fmt(p.valeur)} {s.unite}</div>)}</details>
    </section>)}
    <p style={{ color: '#8BAABD' }}>La projection linéaire suppose une cadence comparable. Une alerte exige au moins cinq contrôles et un R² de 0,60 pour une dérive estimée. Vérification humaine nécessaire.</p>
    <Link to="/qualite/controles">Ouvrir les contrôles qualité</Link> · <Link to="/qualite/nc">Non-conformités</Link>
  </div>;
}
