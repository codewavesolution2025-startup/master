import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../store/auth.context';
import { useSites } from '../../hooks/useReferentiels';

const date = (d?: string | null) => d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Non planifié';
const erreur = (e: any) => Array.isArray(e?.response?.data?.message) ? e.response.data.message.join(' · ') : e?.response?.data?.message || 'Calcul indisponible.';

export default function ReplanificationPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const sites = useSites();
  const [siteChoisi, setSiteChoisi] = useState('');
  const siteId = siteChoisi || user?.siteId || (sites.data || []).find((s: any) => s.actif)?.id || '';
  const [demo, setDemo] = useState(true);
  const [duree, setDuree] = useState(90);
  const [heures, setHeures] = useState(24);
  const [machineId, setMachineId] = useState('');
  const [selection, setSelection] = useState<any>(null);
  const [demoValidee, setDemoValidee] = useState(false);
  const [message, setMessage] = useState('');
  const machines = useQuery({ queryKey: ['replan-machines', siteId], enabled: !demo && !!siteId,
    queryFn: () => api.get('/production/replanifications/machines', { params: { siteId } }).then(r => r.data) });
  const historique = useQuery({ queryKey: ['replan-historique', siteId], enabled: !demo && !!siteId,
    queryFn: () => api.get('/production/replanifications', { params: { siteId } }).then(r => r.data) });
  const scenario = useQuery({ queryKey: ['replan-demo', duree], enabled: demo,
    queryFn: () => api.get('/production/replanifications/demo', { params: { duree } }).then(r => r.data) });
  const proposer = useMutation({ mutationFn: () => api.post('/production/replanifications', { siteId, machineId, dureeMinutes: duree, heures }).then(r => r.data),
    onSuccess: p => { setSelection(p); setMessage('Proposition enregistrée pour examen.'); qc.invalidateQueries({ queryKey: ['replan-historique'] }); } });
  const detail = useMutation({ mutationFn: (id: string) => api.get(`/production/replanifications/${id}`).then(r => r.data),
    onSuccess: p => { setSelection(p); setMessage(''); } });
  const traiter = useMutation({ mutationFn: ({ id, action }: { id: string; action: string }) => api.post(`/production/replanifications/${id}/${action}`).then(r => r.data),
    onSuccess: p => { setSelection((s: any) => ({ ...s, statut: p.statut })); setMessage(p.statut === 'VALIDEE' ? 'Planning ERP mis à jour.' : 'Proposition annulée.');
      qc.invalidateQueries({ queryKey: ['replan-historique'] }); qc.invalidateQueries({ queryKey: ['ordonnancement'] }); } });
  const resultat = demo ? scenario.data?.resultat : selection?.resultat;
  const peutAgir = ['ADMIN', 'RESP_PROD'].includes(user?.role || '');
  const changer = () => { setSelection(null); setDemoValidee(false); setMessage(''); proposer.reset(); traiter.reset(); detail.reset(); };
  const valider = () => {
    if (demo) { setDemoValidee(true); return; }
    if (selection?.id && window.confirm('Appliquer les affectations et horaires proposés aux opérations à faire ?')) traiter.mutate({ id: selection.id, action: 'valider' });
  };
  return <div className="page">
    <div className="page-header"><div><h1 className="page-title">Replanification après incident</h1>
      <p className="page-subtitle">Compare les affectations conservées à une nouvelle proposition avant validation.</p></div></div>
    <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'end' }}>
        <label>Source<br /><select value={demo ? 'demo' : 'erp'} onChange={e => { setDemo(e.target.value === 'demo'); changer(); }}>
          <option value="demo">Scénario fictif</option><option value="erp">Données ERP</option></select></label>
        {!demo && <><label>Site<br /><select value={siteId} disabled={user?.role !== 'ADMIN'} onChange={e => { setSiteChoisi(e.target.value); setMachineId(''); changer(); }}>
          {!siteId && <option value="">Sélectionner</option>}{(sites.data || []).filter((s: any) => s.actif).map((s: any) => <option key={s.id} value={s.id}>{s.code} · {s.nom}</option>)}</select></label>
          <label>Machine concernée<br /><select value={machineId} onChange={e => { setMachineId(e.target.value); changer(); }}>
            <option value="">Sélectionner</option>{(machines.data || []).map((m: any) => <option key={m.id} value={m.id}>{m.code} · {m.nom} · {m.etat_courant}</option>)}</select></label>
          <label>Horizon<br /><select value={heures} onChange={e => { setHeures(Number(e.target.value)); changer(); }}><option value={8}>8 h</option><option value={24}>24 h</option><option value={48}>48 h</option></select></label></>}
        <label>Durée estimée de l’incident (min)<br /><input type="number" min="15" max="480" value={duree} onChange={e => { setDuree(Number(e.target.value)); changer(); }} style={{ width: 100 }} /></label>
        {!demo && <button disabled={!peutAgir || !siteId || !machineId || !Number.isInteger(duree) || duree < 15 || duree > 480 || proposer.isPending}
          onClick={() => proposer.mutate()}>Préparer la proposition</button>}
      </div>
      {demo && <p style={{ color: '#C4B5FD' }}>Deux robots fictifs. L’incident concerne DEMO-ROBOT-01. Aucun OF réel ne sera modifié.</p>}
      {!demo && <p style={{ color: '#8BAABD' }}>Déclarez une indisponibilité estimée. Une machine déjà en défaut reste exclue tant que sa disponibilité n’est pas confirmée.</p>}
      {!demo && machines.isSuccess && !machines.data.length && <p style={{ color: '#FCD34D' }}>Aucune machine réelle connectée sur ce site. Le scénario fictif permet de tester le parcours.</p>}
      {proposer.isError && <p style={{ color: '#FCA5A5' }}>{erreur(proposer.error)}</p>}
    </section>
    {demo && scenario.isError && <p>{erreur(scenario.error)}</p>}
    {resultat && <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <h2>Comparatif · {resultat.machine}</h2>
      <p style={{ color: '#8BAABD' }}>Fin d’incident estimée {date(resultat.finIncident)} · planning à partir de {date(resultat.debutPlanning)}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12 }}>
        {[['Affectations conservées', resultat.maintien], ['Après replanification', resultat.replanifie]].map(([titre, m]: any) => <div key={titre} style={{ background: '#142634', borderRadius: 8, padding: 12 }}>
          <b style={{ color: '#7DD3FC' }}>{titre}</b><div>{m.planifiees} opérations planifiées</div><div>{m.nonPlanifiees} à examiner</div>
          <div>{m.retards} retard(s) · {m.minutesRetard} min cumulées</div><div>Fin du plan après {m.minutesJusquaFin} min</div>
        </div>)}
      </div>
      <h3>Proposition détaillée</h3>
      {resultat.changements.map((c: any) => <div key={c.operationId} style={{ padding: 10, borderBottom: '1px solid #28546A' }}>
        <b>{c.reference} · Op. {c.numero} — {c.libelle}</b>
        {!demo && <div style={{ color: '#8BAABD' }}>Planning ERP actuel · {date(c.actuel?.debut)} → {date(c.actuel?.fin)}</div>}
        <div style={{ color: '#8BAABD' }}>Avec affectation conservée · {c.avant ? `${c.avant.machine} · ${date(c.avant.debut)}` : 'Non planifiée'}</div>
        <div style={{ color: '#7DD3FC' }}>Proposition · {c.machine} · {date(c.debut)} → {date(c.fin)}{c.retard ? ' · retard estimé' : ''}</div>
      </div>)}
      {!!resultat.bloquees?.length && <p style={{ color: '#FCD34D' }}>{resultat.bloquees.map((b: any) => `${b.reference} Op. ${b.numero} · ${b.raison}`).join(' | ')}</p>}
      {!!resultat.sansOperations?.length && <p style={{ color: '#FCD34D' }}>OF sans opérations · {resultat.sansOperations.join(', ')}</p>}
      {!!resultat.enCours?.length && <p style={{ color: '#FCD34D' }}>Opérations en cours à examiner · {resultat.enCours.join(', ')}</p>}
      {demo ? <button onClick={valider} disabled={demoValidee}>{demoValidee ? 'Validation simulée enregistrée à l’écran' : 'Simuler la validation'}</button> : <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button disabled={!peutAgir || !resultat.peutValider || selection.statut !== 'PROPOSEE' || traiter.isPending || Date.now() > new Date(selection.expireLe).getTime()} onClick={valider}>Appliquer au planning ERP</button>
        <button disabled={!peutAgir || selection.statut !== 'PROPOSEE' || traiter.isPending} onClick={() => traiter.mutate({ id: selection.id, action: 'annuler' })}>Annuler la proposition</button>
      </div>}
      {!demo && <p style={{ color: '#8BAABD' }}>Statut {selection.statut} · validité jusqu’à {date(selection.expireLe)}. Les données sont revérifiées à l’application.</p>}
    </section>}
    {message && !demo && <p style={{ color: '#4ADE80' }}>{message}</p>}
    {(traiter.isError || detail.isError) && !demo && <p style={{ color: '#FCA5A5' }}>{erreur(traiter.error || detail.error)}</p>}
    {!demo && <section><h2>Historique des propositions</h2>{(historique.data || []).map((p: any) => <div key={p.id} style={{ padding: 6 }}>
      <button onClick={() => detail.mutate(p.id)}>{date(p.created_at)} · {p.statut} · {p.duree_minutes} min</button></div>)}</section>}
  </div>;
}
