import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../store/auth.context';
import { useSites } from '../../hooks/useReferentiels';

const champs = [
  ['coutHeureMachine', 'Coût machine par heure', 30],
  ['coutHeureRh', 'Coût RH chargé par personne et par heure', 18],
  ['operateursParOperation', 'Opérateurs par opération', 1],
  ['penaliteHeureRetard', 'Coût par heure de retard et par OF', 50],
  ['coutReaffectation', 'Coût par opération réaffectée', 10],
  ['coutHeureImmobilisation', 'Coût d’immobilisation par heure du plan', 80],
] as const;
type Hypotheses = Record<typeof champs[number][0], number>;
const initial = Object.fromEntries(champs.map(([cle, , valeur]) => [cle, valeur])) as Hypotheses;
const montant = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });

export default function DecisionsEconomiquesPage() {
  const { user } = useAuth();
  const sites = useSites();
  const [source, setSource] = useState<'demo' | 'erp'>('demo');
  const [siteChoisi, setSiteChoisi] = useState('');
  const siteId = siteChoisi || user?.siteId || (sites.data || []).find((s: any) => s.actif)?.id || '';
  const [machineId, setMachineId] = useState('');
  const [dureeMinutes, setDuree] = useState(90);
  const [heures, setHeures] = useState(24);
  const [devise, setDevise] = useState('TND');
  const [hypotheses, setHypotheses] = useState<Hypotheses>(initial);
  const machines = useQuery({ queryKey: ['replan-machines', siteId], enabled: source === 'erp' && !!siteId,
    queryFn: () => api.get('/production/replanifications/machines', { params: { siteId } }).then(r => r.data) });
  const calcul = useMutation({ mutationFn: () => api.post('/production/replanifications/evaluation-economique',
    { source, ...(source === 'erp' ? { siteId, machineId } : {}), dureeMinutes, heures, ...hypotheses }).then(r => r.data) });
  const modifier = (f: () => void) => { f(); calcul.reset(); };
  const valide = Number.isInteger(dureeMinutes) && dureeMinutes >= 15 && dureeMinutes <= 480 &&
    champs.every(([cle]) => Number.isFinite(hypotheses[cle]) && hypotheses[cle] >= 0 && hypotheses[cle] <= 1000000) &&
    Number.isInteger(hypotheses.operateursParOperation) && hypotheses.operateursParOperation >= 1 && hypotheses.operateursParOperation <= 100 &&
    (source === 'demo' || (!!siteId && !!machineId));
  const resultat = calcul.data?.evaluation;
  const erreur = (calcul.error as any)?.response?.data?.message;
  return <div className="page">
    <div className="page-header"><div><h1 className="page-title">Décisions économiques</h1>
      <p className="page-subtitle">Comparez le coût estimé de deux plans après un incident machine.</p></div></div>
    <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <h2>1. Définir le scénario</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'end' }}>
        <label>Source<br /><select value={source} onChange={e => modifier(() => { setSource(e.target.value as 'demo' | 'erp'); setMachineId(''); })}>
          <option value="demo">Démonstration fictive</option><option value="erp">Données ERP</option></select></label>
        {source === 'erp' && <><label>Site<br /><select value={siteId} disabled={user?.role !== 'ADMIN'} onChange={e => modifier(() => { setSiteChoisi(e.target.value); setMachineId(''); })}>
          {!siteId && <option value="">Sélectionner</option>}{(sites.data || []).filter((s: any) => s.actif).map((s: any) => <option key={s.id} value={s.id}>{s.code} · {s.nom}</option>)}</select></label>
          <label>Machine concernée<br /><select value={machineId} onChange={e => modifier(() => setMachineId(e.target.value))}>
            <option value="">Sélectionner</option>{(machines.data || []).map((m: any) => <option key={m.id} value={m.id}>{m.code} · {m.nom}</option>)}</select></label>
          <label>Horizon<br /><select value={heures} onChange={e => modifier(() => setHeures(Number(e.target.value)))}>
            <option value={8}>8 h</option><option value={24}>24 h</option><option value={48}>48 h</option></select></label></>}
        <label>Durée de l’incident (min)<br /><input type="number" min="15" max="480" value={dureeMinutes} onChange={e => modifier(() => setDuree(Number(e.target.value)))} style={{ width: 100 }} /></label>
      </div>
      {source === 'demo' && <p style={{ color: '#C4B5FD' }}>Robots et opérations fictifs. Aucune donnée ERP ne sera modifiée.</p>}
      {source === 'erp' && machines.isSuccess && !machines.data.length && <p style={{ color: '#FCD34D' }}>Aucune machine réelle connectée sur ce site. Utilisez la démonstration pour explorer le calcul.</p>}
      {source === 'erp' && machines.isError && <p style={{ color: '#FCA5A5' }}>Impossible de charger les machines.</p>}
    </section>
    <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16, marginBottom: 16 }}>
      <h2>2. Renseigner les hypothèses</h2>
      <p style={{ color: '#8BAABD' }}>Les valeurs proposées sont illustratives. Adaptez-les à votre usine. La devise sert uniquement à l’affichage.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12 }}>
        <label>Devise<br /><select value={devise} onChange={e => modifier(() => setDevise(e.target.value))}><option>TND</option><option>EUR</option><option>USD</option></select></label>
        {champs.map(([cle, label]) => <label key={cle}>{label}{cle === 'operateursParOperation' ? '' : ` (${devise})`}<br />
          <input type="number" min={cle === 'operateursParOperation' ? 1 : 0} max={cle === 'operateursParOperation' ? 100 : 1000000}
            step={cle === 'operateursParOperation' ? 1 : 0.01} value={hypotheses[cle]} onChange={e => modifier(() => setHypotheses(h => ({ ...h, [cle]: Number(e.target.value) })))} /></label>)}
      </div>
      <button style={{ marginTop: 16 }} disabled={!valide || calcul.isPending} onClick={() => calcul.mutate()}>Comparer les scénarios</button>
      {calcul.isError && <p style={{ color: '#FCA5A5' }}>{Array.isArray(erreur) ? erreur.join(' · ') : erreur || 'Calcul indisponible.'}</p>}
    </section>
    {calcul.isPending && <p>Calcul en cours…</p>}
    {resultat && <section style={{ border: '1px solid #28546A', borderRadius: 12, padding: 16 }}>
      <h2>3. Comparatif économique · {calcul.data.machine}</h2>
      {!resultat.comparable ? <p style={{ color: '#FCD34D' }}>{resultat.raison} Vérifiez les opérations bloquées et les OF incomplets.</p> : <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12 }}>
          {[['Affectations conservées', resultat.reference], ['Replanification proposée', resultat.scenario]].map(([titre, m]: any) =>
            <div key={titre} style={{ background: '#142634', borderRadius: 8, padding: 12 }}><b style={{ color: '#7DD3FC' }}>{titre}</b>
              <h3>{montant(m.total)} {devise}</h3><div>Machine · {montant(m.machine)} {devise}</div><div>RH · {montant(m.rh)} {devise}</div>
              <div>Retards · {montant(m.retard)} {devise}</div><div>Réaffectations · {montant(m.transfert)} {devise}</div>
              <div>Immobilisation · {montant(m.immobilisation)} {devise} ({montant(m.heuresImmobilisation)} h)</div>
              <div>{montant(m.heuresRetard)} h de retard cumulées · {m.reaffectations} réaffectation(s)</div></div>)}
        </div>
        <p style={{ color: resultat.ecartEstime >= 0 ? '#4ADE80' : '#FCA5A5', fontWeight: 700 }}>
          {resultat.ecartEstime >= 0 ? 'Économie estimée' : 'Surcoût estimé'} · {montant(Math.abs(resultat.ecartEstime))} {devise}</p>
        {!!calcul.data.sansEcheance && <p style={{ color: '#FCD34D' }}>{calcul.data.sansEcheance} opération(s) sans échéance. Le coût de leur retard est exclu.</p>}
      </>}
    </section>}
    <p style={{ color: '#8BAABD', fontSize: 12 }}>Estimation par planification heuristique sur les opérations planifiées. Les taux sont uniformes, sans conversion de devise. L’immobilisation est valorisée jusqu’à la fin du plan. Évitez de compter le même coût dans les pénalités de retard. Les coûts d’arrêt et les opérations déjà en cours sont exclus. Aucune économie réelle n’est mesurée et aucun planning n’est appliqué.</p>
  </div>;
}
