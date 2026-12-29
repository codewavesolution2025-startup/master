import { useEffect, useState } from 'react';
import api from '../../services/api';

type Mesure = { cle: string; avant: number | null; apres: number | null };
type Suivi = { version: number; avancement: number | null; modules: Record<string, string>; mesures: Mesure[];
  periode_avant: string; periode_apres: string; source_mesures: string; accord_diffusion: string };
type Catalogue = { modules: string[]; etats: string[]; indicateurs: { cle: string; label: string; unite: string; sens: string }[] };
const vide = (): Suivi => ({ version: 0, avancement: null, modules: {}, mesures: [], periode_avant: '', periode_apres: '', source_mesures: '', accord_diffusion: 'INCONNU' });
const libelles: Record<string, string> = { A_FAIRE: 'À faire', EN_COURS: 'En cours', INSTALLE: 'Installé', EN_PRODUCTION: 'En production' };
const erreur = (e: any) => Array.isArray(e?.response?.data?.message) ? e.response.data.message.join(' · ') : e?.response?.data?.message || 'Le suivi est indisponible.';

export default function SuiviPilote({ id, editable }: { id: string; editable: boolean }) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [suivi, setSuivi] = useState<Suivi>(vide);
  const [message, setMessage] = useState('');
  const [echec, setEchec] = useState(false);
  const [chargement, setChargement] = useState(true);
  const [enregistrement, setEnregistrement] = useState(false);
  const [recharge, setRecharge] = useState(0);
  useEffect(() => {
    let actif = true;
    setChargement(true); setMessage(''); setEchec(false); setCatalogue(null);
    api.get(`/admin/deploiements/${id}/pilote`).then(r => {
      if (!actif) return;
      const { suivi: s, catalogue: c } = r.data;
      setCatalogue(c); setSuivi(s ? { version: s.version, avancement: s.avancement, modules: s.modules,
        mesures: s.mesures, periode_avant: s.periode_avant, periode_apres: s.periode_apres,
        source_mesures: s.source_mesures, accord_diffusion: s.accord_diffusion } : vide());
    }).catch(e => { if (actif) { setMessage(erreur(e)); setEchec(true); } })
      .finally(() => { if (actif) setChargement(false); });
    return () => { actif = false; };
  }, [id, recharge]);

  const mesure = (cle: string) => suivi.mesures.find(m => m.cle === cle) || { cle, avant: null, apres: null };
  const changerMesure = (cle: string, champ: 'avant' | 'apres', valeur: string) => setSuivi(s => ({ ...s,
    mesures: [...s.mesures.filter(m => m.cle !== cle), { ...s.mesures.find(m => m.cle === cle) || { cle, avant: null, apres: null },
      [champ]: valeur === '' ? null : Number(valeur) }] }));
  const sauver = async () => {
    setEnregistrement(true); setMessage(''); setEchec(false);
    try {
      const r = await api.put(`/admin/deploiements/${id}/pilote`, suivi);
      setSuivi(s => ({ ...s, version: r.data.version })); setMessage('Suivi enregistré.');
    } catch (e) { setMessage(erreur(e)); setEchec(true); }
    finally { setEnregistrement(false); }
  };
  if (chargement) return <p>Chargement du suivi…</p>;
  if (!catalogue) return <p role="alert">{message} <button onClick={() => setRecharge(v => v + 1)}>Réessayer</button></p>;
  return <section style={{ borderTop: '1px solid #28546A', paddingTop: 16, marginTop: 16 }}>
    <h3>Preuve de valeur du pilote</h3>
    <p style={{ color: '#8BAABD', fontSize: 12 }}>Suivez l’installation et les résultats mesurés. Les valeurs sont saisies par le responsable du pilote.</p>
    <fieldset disabled={!editable || enregistrement} style={{ border: 0, padding: 0, margin: 0 }}>
      <label>Avancement global (%)<br /><input type="number" min="0" max="100" value={suivi.avancement ?? ''}
        onChange={e => setSuivi(s => ({ ...s, avancement: e.target.value === '' ? null : Number(e.target.value) }))} /></label>
      <h4>Déploiement par module</h4>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 8 }}>
        {catalogue.modules.map(m => <label key={m}>{m}<br /><select value={suivi.modules[m] || ''}
          onChange={e => { const etat = e.target.value; setSuivi(s => {
            const modules = { ...s.modules }; if (etat) modules[m] = etat; else delete modules[m];
            return { ...s, modules };
          }); }}>
          <option value="">Non renseigné</option>{catalogue.etats.map(etat => <option key={etat} value={etat}>{libelles[etat]}</option>)}
        </select></label>)}
      </div>
      <h4>Résultats avant et après</h4>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: 12, textAlign: 'left' }}>
        <thead><tr><th>Indicateur</th><th>Avant</th><th>Après</th><th>Évolution</th></tr></thead>
        <tbody>{catalogue.indicateurs.map(i => {
          const m = mesure(i.cle);
          const evolution = m.avant != null && m.apres != null && m.avant > 0 ? (m.apres - m.avant) / m.avant * 100 : null;
          return <tr key={i.cle}><td>{i.label} ({i.unite})</td>{(['avant', 'apres'] as const).map(champ => <td key={champ}>
            <input aria-label={`${i.label} ${champ}`} type="number" min="0" max={i.unite === '%' ? 100 : undefined} step="any" style={{ width: 70 }}
              value={m[champ] ?? ''} onChange={e => changerMesure(i.cle, champ, e.target.value)} /></td>)}
            <td>{evolution == null ? '—' : `${evolution > 0 ? '+' : ''}${evolution.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`}</td></tr>;
        })}</tbody>
      </table></div>
      {([['periode_avant', 'Période avant'], ['periode_apres', 'Période après'], ['source_mesures', 'Source des mesures']] as const).map(([cle, label]) =>
        <label key={cle} style={{ display: 'block', marginTop: 8 }}>{label}<br />
          <input style={{ width: '100%' }} maxLength={cle === 'source_mesures' ? 1000 : 200} value={suivi[cle]}
            onChange={e => setSuivi(s => ({ ...s, [cle]: e.target.value }))} /></label>)}
      <label style={{ display: 'block', marginTop: 8 }}>Accord du client pour diffuser les résultats<br />
        <select value={suivi.accord_diffusion} onChange={e => setSuivi(s => ({ ...s, accord_diffusion: e.target.value }))}>
          <option value="INCONNU">À vérifier</option><option value="ACCORDE">Accord obtenu</option><option value="REFUSE">Refusé</option>
        </select></label>
    </fieldset>
    {editable && <button disabled={enregistrement} onClick={sauver} style={{ marginTop: 12 }}>Enregistrer le suivi</button>}
    {message && <p role="status" style={{ color: echec ? '#FCA5A5' : '#4ADE80' }}>{message}
      {echec && <button onClick={() => setRecharge(v => v + 1)}>Recharger</button>}</p>}
    <p style={{ color: '#8BAABD', fontSize: 11 }}>Les coûts sont agrégés par OF. Les écarts ne prouvent pas à eux seuls un gain causé par la solution. Aucune diffusion automatique.</p>
  </section>;
}
