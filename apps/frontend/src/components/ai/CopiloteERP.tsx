import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { useAuth } from '../../store/auth.context';
import { useSites } from '../../hooks/useReferentiels';

type Echange = { question: string; reponse?: string; sources?: { titre: string; detail: string; chemin: string }[]; contexte?: string; erreur?: boolean };
const questions = ['Que dois-je faire aujourd’hui ?', 'Pourquoi la production ralentit-elle ?', 'Quelle machine nécessite une intervention ?', 'Quelles dérives qualité surveiller ?', 'Quels articles sont en rupture ?', 'Quels OF sont prioritaires ?'];

export default function CopiloteERP({ fermer }: { fermer: () => void }) {
  const { user } = useAuth();
  const { data: sites = [] } = useSites();
  const [siteId, setSiteId] = useState(user?.siteId || '');
  const [source, setSource] = useState('reelle');
  const [question, setQuestion] = useState('');
  const [echanges, setEchanges] = useState<Echange[]>([]);
  const [attente, setAttente] = useState(false);
  const envoyer = async (texte: string) => {
    const q = texte.trim();
    if (q.length < 2 || attente) return;
    setQuestion(''); setAttente(true);
    setEchanges(e => [...e, { question: q }]);
    try {
      const { data } = await api.post('/copilote/question', { question: q, source, ...(siteId ? { siteId } : {}) }, { timeout: 60000 });
      setEchanges(e => [...e.slice(0, -1), { question: q, reponse: data.reponse, sources: data.sources,
        contexte: `${data.site.code} · ${data.simulation ? 'simulation atelier' : 'ERP'} · ${new Date(data.calculeLe).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` }]);
    } catch (e: any) {
      setEchanges(v => [...v.slice(0, -1), { question: q, erreur: true, reponse: e.response?.data?.message || 'Analyse indisponible. Réessayez.' }]);
    } finally { setAttente(false); }
  };
  return <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1, color: '#C4DCF0' }}>
    <div style={{ padding: '10px 12px', borderBottom: '1px solid #25485d', display: 'grid', gap: 7 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <select aria-label="Source du copilote" value={source} disabled={attente} onChange={e => setSource(e.target.value)} style={{ flex: 1 }}>
          <option value="reelle">ERP réel</option><option value="simulation">Simulateur atelier</option></select>
        {user?.role === 'ADMIN' && <select aria-label="Site du copilote" value={siteId} disabled={attente} onChange={e => setSiteId(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
          <option value="">Site automatique</option>{sites.filter((s: any) => s.actif).map((s: any) => <option key={s.id} value={s.id}>{s.code}</option>)}</select>}
      </div>
      <small style={{ color: '#8BAABD' }}>Analyse locale en lecture seule · réponses fondées sur les données du site.</small>
    </div>
    <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'grid', alignContent: 'start', gap: 12 }}>
      {!echanges.length && <><b>Que souhaitez-vous analyser ?</b>{questions.map(q => <button key={q} onClick={() => envoyer(q)}
        style={{ textAlign: 'left', padding: 9, background: '#142634', border: '1px solid #28546A', borderRadius: 8, color: '#C4DCF0', cursor: 'pointer' }}>{q}</button>)}</>}
      {echanges.map((e, i) => <div key={i} style={{ display: 'grid', gap: 6 }}>
        <div style={{ justifySelf: 'end', background: '#14558b', padding: 9, borderRadius: 9 }}>{e.question}</div>
        <div style={{ background: '#142634', border: '1px solid #28546A', padding: 10, borderRadius: 9, fontSize: 13 }}>
          {e.reponse || 'Analyse en cours…'}
          {e.contexte && <div style={{ color: '#8BAABD', fontSize: 11, marginTop: 6 }}>{e.contexte}</div>}
          {e.sources?.map((s, j) => <div key={j} style={{ marginTop: 8, borderLeft: '2px solid #3985a5', paddingLeft: 8 }}>
            <b>{s.titre}</b><div>{s.detail}</div><Link to={s.chemin} onClick={fermer} style={{ color: '#7DD3FC' }}>Ouvrir le suivi →</Link></div>)}
        </div>
      </div>)}
    </div>
    <form onSubmit={e => { e.preventDefault(); envoyer(question); }} style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid #25485d' }}>
      <input aria-label="Question au copilote" value={question} maxLength={500} onChange={e => setQuestion(e.target.value)} placeholder="Posez une question…" style={{ flex: 1, minWidth: 0 }} />
      <button disabled={attente || question.trim().length < 2} type="submit">Envoyer</button>
    </form>
  </div>;
}
