import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';

const etapes = ['Prise', 'Transfert', 'Dépose', 'Retour'];
const poses = [[-55, 105], [-15, 75], [25, 45], [-5, 95]];
const point = (x: number, y: number, longueur: number, angle: number) => ({
  x: x + longueur * Math.cos(angle * Math.PI / 180), y: y + longueur * Math.sin(angle * Math.PI / 180),
});

function RobotVisuel({ etape }: { etape: number }) {
  const [a, b] = poses[etape] || poses[0];
  const base = { x: 138, y: 190 };
  const coude = point(base.x, base.y, 85, a);
  const pince = point(coude.x, coude.y, 78, b);
  return <svg viewBox="0 0 360 245" role="img" aria-label={`Robot virtuel, étape ${etapes[etape]}`} style={{ width: '100%', maxHeight: 290, background: '#101F2B', borderRadius: 10 }}>
    <path d="M20 212 H340 M30 230 H330" stroke="#37566B" strokeWidth="2" />
    <rect x="30" y="195" width="64" height="16" rx="3" fill="#37566B" />
    <rect x="48" y="179" width="28" height="16" rx="3" fill={etape === 0 ? '#FBBF24' : '#688BA3'} />
    <rect x="270" y="195" width="64" height="16" rx="3" fill="#37566B" />
    <rect x="117" y="188" width="43" height="23" rx="4" fill="#526F83" />
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d={`M${base.x} ${base.y} L${coude.x} ${coude.y} L${pince.x} ${pince.y}`} fill="none" stroke="#263F50" strokeWidth="24" />
      <path d={`M${base.x} ${base.y} L${coude.x} ${coude.y} L${pince.x} ${pince.y}`} fill="none" stroke="#38BDF8" strokeWidth="15" />
      {[base, coude, pince].map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={i === 0 ? 13 : 10} fill="#17384A" stroke="#7DD3FC" strokeWidth="4" />)}
      <path d={`M${pince.x} ${pince.y + 8} v10 m-9 0 v9 m18 -9 v9`} fill="none" stroke="#FBBF24" strokeWidth="4" />
    </g>
    <text x="14" y="22" fill="#94AFC1" fontSize="12">Cellule virtuelle · vue schématique</text>
    <text x="34" y="224" fill="#94AFC1" fontSize="11">Entrée</text><text x="275" y="224" fill="#94AFC1" fontSize="11">Sortie</text>
  </svg>;
}

const erreurs = (e: any) => Array.isArray(e?.response?.data?.message) ? e.response.data.message.join(', ') : e?.response?.data?.message || 'Une erreur est survenue.';

export default function RobotiqueVirtuellePage() {
  const qc = useQueryClient();
  const catalogue = useQuery({ queryKey: ['robot-catalogue'], queryFn: () => api.get('/robotique/virtuel/catalogue').then(r => r.data) });
  const cycles = useQuery({ queryKey: ['robot-cycles'], queryFn: () => api.get('/robotique/virtuel/cycles').then(r => r.data) });
  const [machineId, setMachineId] = useState('');
  const [operationId, setOperationId] = useState('');
  const [quantite, setQuantite] = useState(10);
  const [cycleId, setCycleId] = useState('');
  const [lecture, setLecture] = useState(false);
  const machines: any[] = catalogue.data?.machines || [];
  const id = machines.some(m => m.id === machineId) ? machineId : (machines.find(m => m.code === 'ROB-DEMO-001') || machines[0])?.id || '';
  const machine = machines.find(m => m.id === id);
  const operations = (catalogue.data?.operations || []).filter((o: any) => o.machine_id === id || (!o.machine_id && o.poste_charge_id === machine?.poste_charge_id));
  const liste: any[] = cycles.data || [];
  const cycle = liste.find(c => c.id === cycleId);
  const rafraichir = () => qc.invalidateQueries({ queryKey: ['robot-cycles'] });
  const creer = useMutation({ mutationFn: () => api.post('/robotique/virtuel/cycles', { machineId: id, operationId: operationId || undefined, quantite }).then(r => r.data),
    onSuccess: async c => { setLecture(false); setCycleId(c.id); await rafraichir(); } });
  const agir = useMutation({ mutationFn: (action: string) => api.post(`/robotique/virtuel/cycles/${cycleId}/actions`, { action }).then(r => r.data),
    onSuccess: async () => { await rafraichir(); } });
  useEffect(() => {
    if (!lecture || cycle?.statut !== 'EN_COURS' || agir.isPending) return;
    const timer = setTimeout(() => agir.mutate('ETAPE_SUIVANTE'), 800);
    return () => clearTimeout(timer);
  }, [lecture, cycle?.id, cycle?.statut, cycle?.etape_index, cycle?.pieces_terminees, agir.isPending]);
  useEffect(() => { if (agir.isError || cycle?.statut !== 'EN_COURS') setLecture(false); }, [agir.isError, cycle?.statut]);
  const action = (a: string) => { setLecture(false); agir.mutate(a); };
  const statut = cycle?.statut;
  return <div className="page">
    <div className="page-header"><div><h1 className="page-title">Cellule robotisée virtuelle</h1>
      <p className="page-subtitle">Simulation de cycle liée aux ressources et aux opérations de l’ERP.</p></div></div>
    <div style={{ color: '#C4B5FD', background: '#25203A', padding: 12, borderRadius: 8, marginBottom: 16 }}>Simulation uniquement · aucun mouvement physique ni stock modifié.</div>
    {catalogue.isError && <p>Catalogue indisponible.</p>}
    <section style={{ border: '1px solid #28546A', padding: 16, borderRadius: 12, marginBottom: 16 }}>
      <h2>Préparer un cycle</h2>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
        <label>Cellule<br /><select value={id} onChange={e => { setMachineId(e.target.value); setOperationId(''); }}>
          {!machines.length && <option value="">Aucune cellule simulée</option>}
          {machines.map(m => <option key={m.id} value={m.id}>{m.code} · {m.nom}</option>)}
        </select></label>
        <label>Opération d’OF<br /><select value={operationId} onChange={e => setOperationId(e.target.value)}>
          <option value="">Démonstration autonome</option>
          {operations.map((o: any) => <option key={o.id} value={o.id}>{o.reference} · {o.numero_op} · {o.libelle}</option>)}
        </select></label>
        <label>Quantité<br /><input type="number" min="1" max="100" value={quantite} onChange={e => setQuantite(Number(e.target.value))} style={{ width: 85 }} /></label>
        <button disabled={!id || !Number.isInteger(quantite) || quantite < 1 || quantite > 100 || creer.isPending} onClick={() => creer.mutate()}>Créer le brouillon</button>
      </div>
      {machine && <p style={{ color: '#8BAABD' }}>Cadence nominale {machine.cadence_nominale} pièces/h · durée estimée {(quantite * 3600 / machine.cadence_nominale / 60).toFixed(1)} min · maintenance {machine.prioriteMaintenance.replaceAll('_', ' ').toLowerCase()}</p>}
      {machine && <div style={{ color: '#7DD3FC', marginBottom: 8 }}><b>Conseil de préparation</b> · {machine.motifConseil} 
        <button onClick={() => {
          const op = operations.find((o: any) => o.id === operationId);
          const reste = op ? Math.floor(Number(op.quantite_prevue) - Number(op.qte_bonne)) : 100;
          setQuantite(Math.max(0, Math.min(machine.lotConseille, reste)));
        }}>Appliquer la quantité conseillée</button>
      </div>}
      {!operations.length && <p style={{ color: '#8BAABD' }}>Aucune opération d’OF disponible pour cette cellule. Une démonstration autonome reste possible.</p>}
      {creer.isError && <p style={{ color: '#FCA5A5' }}>{erreurs(creer.error)}</p>}
    </section>
    <section style={{ border: '1px solid #28546A', padding: 16, borderRadius: 12 }}>
      <h2>Jumeau numérique</h2>
      <label>Cycle enregistré  <select value={cycleId} onChange={e => { setLecture(false); setCycleId(e.target.value); agir.reset(); }}>
        <option value="">Sélectionner un cycle</option>
        {liste.map(c => <option key={c.id} value={c.id}>{c.machine_code} · {c.contexte?.ofReference || 'Démo autonome'} · {c.statut} · {new Date(c.created_at).toLocaleString('fr-FR')}</option>)}
      </select></label>
      {cycles.isError && <p>Cycles indisponibles.</p>}
      {cycle && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, marginTop: 16 }}>
        <RobotVisuel etape={cycle.etape_index} />
        <div style={{ display: 'grid', gap: 8 }}>
          <b>{cycle.machine_code} · {statut}</b>
          <div>{cycle.contexte?.ofReference || 'Démonstration autonome'} · {cycle.pieces_terminees}/{cycle.quantite} pièces virtuelles</div>
          <div style={{ height: 7, background: '#263F50', borderRadius: 4 }}><div style={{ height: '100%', width: `${100 * cycle.pieces_terminees / cycle.quantite}%`, background: '#38BDF8', borderRadius: 4 }} /></div>
          <div>{etapes.map((e, i) => <span key={e} style={{ display: 'inline-block', margin: 3, padding: '4px 7px', borderRadius: 5, background: statut === 'EN_COURS' && i === cycle.etape_index ? '#155E75' : '#243847' }}>{e}</span>)}</div>
          <div style={{ color: '#8BAABD' }}>{cycle.contexte?.recommandation}</div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {statut === 'BROUILLON' && <button disabled={agir.isPending} onClick={() => action('VALIDER')}>Valider le cycle</button>}
            {statut === 'VALIDE' && <button disabled={agir.isPending} onClick={() => action('DEMARRER')}>Démarrer la simulation</button>}
            {statut === 'EN_COURS' && <><button disabled={agir.isPending || lecture} onClick={() => action('ETAPE_SUIVANTE')}>Étape suivante</button>
              <button onClick={() => setLecture(!lecture)}>{lecture ? 'Pause' : 'Lecture accélérée'}</button></>}
            {['BROUILLON', 'VALIDE', 'EN_COURS'].includes(statut) && <button disabled={agir.isPending} onClick={() => action('INTERROMPRE')}>Interrompre</button>}
          </div>
          {agir.isError && <div style={{ color: '#FCA5A5' }}>{erreurs(agir.error)}</div>}
          <details><summary>Journal des validations</summary>{cycle.journal?.map((j: any, i: number) => <div key={i}>{j.action} · {new Date(j.date).toLocaleString('fr-FR')}</div>)}</details>
        </div>
      </div>}
    </section>
  </div>;
}
