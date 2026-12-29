import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';

const date = (d: string) => new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function OrdonnancementPage() {
  const [heures, setHeures] = useState(24);
  const [simulation, setSimulation] = useState(false);
  const [demo, setDemo] = useState(false);
  const plan = useQuery({ queryKey: ['ordonnancement', heures, simulation, demo],
    queryFn: () => api.get('/production/ordonnancement' + (demo ? '/demo' : ''),
      { params: demo ? undefined : { heures, simulation } }).then(r => r.data) });
  const propositions: any[] = plan.data?.propositions || [];
  const bloquees: any[] = plan.data?.bloquees || [];
  return <div className="page">
    <div className="page-header"><div><h1 className="page-title">Ordonnancement intelligent</h1>
      <p className="page-subtitle">Proposition de passage des opérations selon les ressources, les précédences et les échéances.</p></div></div>
    <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
        <label>Source  <select value={demo ? 'demo' : 'erp'} onChange={e => setDemo(e.target.value === 'demo')}>
          <option value="erp">Données ERP</option><option value="demo">Scénario fictif</option></select></label>
        {!demo && <><label>Horizon  <select value={heures} onChange={e => setHeures(Number(e.target.value))}>
          <option value={8}>8 h</option><option value={24}>24 h</option><option value={48}>48 h</option></select></label>
          <label><input type="checkbox" checked={simulation} onChange={e => setSimulation(e.target.checked)} /> Inclure les machines simulées</label></>}
        <button onClick={() => plan.refetch()} disabled={plan.isFetching}>Recalculer</button>
      </div>
      <p style={{ color: '#8BAABD', fontSize: '.85rem' }}>Les opérations en cours occupent leur machine. Les précédences, les disponibilités vérifiées et les alertes de maintenance sont prises en compte. Le calcul propose un planning sans modifier les OF.</p>
      {demo && <p style={{ color: '#C4B5FD' }}>Scénario fictif · deux robots virtuels, dont un écarté pour contrôle maintenance.</p>}
    </section>
    {plan.isLoading ? <p>Calcul en cours…</p> : plan.isError ? <p style={{ color: '#FCA5A5' }}>{(plan.error as any)?.response?.data?.message || 'Calcul indisponible.'}</p> : <>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 14 }}>
        <b style={{ color: '#4ADE80' }}>{propositions.length} opérations proposées</b>
        <b style={{ color: '#FCD34D' }}>{bloquees.length} à examiner</b>
        <b style={{ color: '#FCA5A5' }}>{propositions.filter(p => p.retard).length} retard(s) estimé(s)</b>
      </div>
      <h2>Ordre de passage proposé</h2>
      {!propositions.length && <p style={{ color: '#8BAABD' }}>Aucune opération planifiable dans ce périmètre. Consulte les motifs ci-dessous ou ouvre le scénario fictif.</p>}
      <div style={{ display: 'grid', gap: 8 }}>
        {propositions.map((p, i) => <div key={p.operationId} style={{ border: '1px solid #28546A', borderLeft: '4px solid #38BDF8', borderRadius: 8, padding: 12 }}>
          <b style={{ color: '#7DD3FC' }}>{i + 1}. {p.reference} · Op. {p.numero} — {p.libelle}</b>
          <div>{p.machine}{p.simulee ? ' · simulée' : ''} · {date(p.debut)} → {date(p.fin)}</div>
          <div style={{ color: p.retard ? '#FCA5A5' : '#8BAABD', fontSize: '.8rem' }}>{p.echeance ? `Échéance ${p.echeance}` : 'Sans échéance'}{p.retard ? ' · retard estimé' : ''}</div>
        </div>)}
      </div>
      {!!bloquees.length && <><h2>Opérations à examiner</h2>{bloquees.map(b => <div key={b.operationId} style={{ padding: 9, borderBottom: '1px solid #28546A', color: '#FCD34D' }}>
        {b.reference} · Op. {b.numero} · {b.raison}</div>)}</>}
      {!!plan.data?.sansOperations?.length && <><h2>OF sans opérations</h2><p style={{ color: '#FCD34D' }}>
        {plan.data.sansOperations.join(' · ')}. Vérifie leur gamme et génère leurs opérations depuis les ordres de fabrication pour les inclure au calcul.
      </p></>}
    </>}
    <p style={{ color: '#7898AC', fontSize: '.75rem' }}>Méthode heuristique de capacité unitaire. Les calendriers et fermetures utilisent le fuseau du serveur. Sans calendrier, le poste est supposé ouvert en continu. Les horaires restent des estimations à valider avec l’atelier.</p>
  </div>;
}
