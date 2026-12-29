import { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePersonnelOf, useSequenceTeintes, messageErreur, api } from '../../hooks/useMrp';
import { useSites } from '../../hooks/useReferentiels';
import { Table, Badge, Button, Select } from '../../components/ui';
import { styles, fmtQte, fmtDate } from '../ventes/commun';

// ═══════════════════════════════════════════════════════════════════════════
// OF : personnel (responsable + opérateur de chaque ordre de travail)
// Plasturgie : ordre de passage des couleurs sur les presses
// ═══════════════════════════════════════════════════════════════════════════

const NIVEAU: Record<string, { label: string; couleur: string }> = {
  APPRENTI: { label: 'Apprenti', couleur: '#FCD34D' }, AUTONOME: { label: 'Autonome', couleur: '#4FC3F7' },
  EXPERT: { label: 'Expert', couleur: '#4ADE80' }, FORMATEUR: { label: 'Formateur', couleur: '#A78BFA' },
};
const STATUT_OP: Record<string, string> = { A_FAIRE: 'À faire', EN_COURS: 'En cours', SUSPENDUE: 'Suspendue', TERMINEE: 'Terminée' };

/** Appel pouvant être refusé (409 confirmable) : confirmation puis relance avec forcer */
async function avecConfirmation(appel: (forcer: boolean) => Promise<any>) {
  try { return await appel(false); } catch (e: any) {
    const d = e?.response?.data;
    const conf = e?.response?.status === 409 && (d?.confirmable || d?.message?.confirmable);
    if (!conf) { alert(messageErreur(e)); return null; }
    const texte = typeof d.message === 'string' ? d.message : d.message?.message;
    if (!window.confirm(`⚠️ ${texte}\n\nAffecter quand même ?`)) return null;
    try { return await appel(true); } catch (e2) { alert(messageErreur(e2)); return null; }
  }
}

export function PersonnelOf({ of }: { of: any }) {
  const qc = useQueryClient();
  const { data, isLoading } = usePersonnelOf(of.id);
  const [responsable, setResponsable] = useState('');
  const [choix, setChoix] = useState<Record<string, string>>({});
  const [envoi, setEnvoi] = useState(false);
  const fini = ['CLOS', 'ANNULE'].includes(of.statut);

  useEffect(() => {
    if (!data) return;
    setResponsable(data.responsable?.id || '');
    setChoix(Object.fromEntries(data.operations.map((o: any) => [o.id, o.operateurId || ''])));
  }, [data]);

  if (isLoading || !data) return <div style={{ color: '#3A6278' }}>Chargement…</div>;
  if (of.statut === 'PLANIFIE' && !data.operations.length) {
    return <div style={styles.info}>Brouillon : les ordres de travail (et donc les postes à pourvoir) sont créés à la confirmation. Vous pouvez déjà désigner le responsable après confirmation.</div>;
  }
  const modifie = responsable !== (data.responsable?.id || '') || data.operations.some((o: any) => (choix[o.id] || '') !== (o.operateurId || ''));
  const proposer = () => setChoix(c => Object.fromEntries(data.operations.map((o: any) => [o.id, o.statut === 'TERMINEE' ? c[o.id] : (c[o.id] || o.proposition?.id || '')])));
  const nbPropositions = data.operations.filter((o: any) => o.statut !== 'TERMINEE' && !choix[o.id] && o.proposition).length;

  const enregistrer = async () => {
    setEnvoi(true);
    const r = await avecConfirmation((forcer) => api.put(`/ordres-fabrication/${of.id}/personnel`, {
      responsableId: responsable || null,
      operations: data.operations.filter((o: any) => o.statut !== 'TERMINEE').map((o: any) => ({ operationId: o.id, operateurId: choix[o.id] || null })),
      forcer,
    }));
    setEnvoi(false);
    if (r) ['of-personnel', 'ordres-fabrication', 'of-operations'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '14px', alignItems: 'end', flexWrap: 'wrap', marginBottom: '12px' }}>
        <div style={{ minWidth: 280 }}>
          <div style={styles.sous}>Responsable de l'OF</div>
          <Select value={responsable} onChange={setResponsable} placeholder="— aucun —"
            options={data.responsables.map((e: any) => ({ value: e.id, label: `${e.nom} ${e.prenom} · ${e.fonction || e.matricule}${e.encadrant ? ' ★ encadrant' : ''}` }))} />
        </div>
        <div style={{ ...styles.sous, flex: 1 }}>Habilitations et absences vérifiées au {fmtDate(data.date)} (début prévu de l'OF, ou aujourd'hui).</div>
        {!fini && nbPropositions > 0 && <Button variant="secondary" onClick={proposer}>Proposer ({nbPropositions})</Button>}
        {!fini && <Button disabled={!modifie || envoi} onClick={enregistrer}>Enregistrer</Button>}
      </div>

      <Table data={data.operations} emptyText="Pas d'ordre de travail (OF sans gamme)"
        columns={[
          { key: 'n', header: 'Op.', width: '55px', render: (o: any) => <b style={{ color: '#4FC3F7', fontFamily: 'monospace' }}>{o.numeroOp}</b> },
          { key: 'l', header: 'Opération', render: (o: any) => <div><div style={{ color: '#C4DCF0' }}>{o.libelle}</div><div style={styles.sous}>{o.machineCode ? `${o.machineCode} · ` : ''}{o.posteCode}</div></div> },
          { key: 's', header: 'Statut', width: '90px', render: (o: any) => <span style={{ color: '#94A3B8', fontSize: '0.8rem' }}>{STATUT_OP[o.statut] || o.statut}</span> },
          { key: 'op', header: 'Opérateur', width: '330px', render: (o: any) => {
            if (o.statut === 'TERMINEE' || fini) return <span style={{ color: '#C4DCF0' }}>{o.operateur ? `${o.operateur.prenom} ${o.operateur.nom}` : '—'}</span>;
            const ids = new Set(o.candidats.map((c: any) => c.id));
            const options = [
              ...o.candidats.map((c: any) => ({ value: c.id, label: `${c.nom} ${c.prenom} — ${NIVEAU[c.niveau]?.label ?? c.niveau}${c.expiree ? ' (expirée)' : ''}${c.absence ? ` · absent (${c.absence})` : ''}${c.affecteIci ? ' · affecté ici' : ''}` })),
              ...data.responsables.filter((e: any) => !ids.has(e.id)).map((e: any) => ({ value: e.id, label: `${e.nom} ${e.prenom} — non habilité` })),
            ];
            return <Select value={choix[o.id] || ''} onChange={v => setChoix(c => ({ ...c, [o.id]: v }))} options={options} placeholder="— à affecter —" />;
          } },
          { key: 'h', header: 'Habilités', width: '230px', render: (o: any) => (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {o.candidats.slice(0, 5).map((c: any) => (
                <span key={c.id} title={`${NIVEAU[c.niveau]?.label}${c.absence ? ` — absent (${c.absence})` : ''}${c.affecteA ? ` — affecté : ${c.affecteA}` : ''}`}
                  style={{ fontSize: '0.72rem', padding: '1px 6px', borderRadius: 4, border: `1px solid ${(NIVEAU[c.niveau]?.couleur || '#94A3B8')}55`,
                    color: c.disponible ? NIVEAU[c.niveau]?.couleur : '#5A7A90', textDecoration: c.disponible ? 'none' : 'line-through' }}>
                  {c.prenom} {c.nom[0]}.
                </span>
              ))}
              {!o.candidats.length && <span style={{ color: '#FCA5A5', fontSize: '0.78rem' }}>Personne n'est habilité (RH › Habilitations)</span>}
            </div>) },
        ]} />
      <p style={styles.sous}>La proposition privilégie la personne affectée à cette machine ou ce poste ce jour-là (RH › Qui fait quoi), habilitée, présente et non apprentie. L'opérateur peut aussi être choisi au démarrage de l'opération.</p>
    </div>
  );
}

const DIFFICULTE: Record<string, { label: string; couleur: string }> = {
  FACILE: { label: 'clair → foncé', couleur: '#4ADE80' }, MOYEN: { label: 'purge moyenne', couleur: '#FCD34D' }, DIFFICILE: { label: 'foncé → clair', couleur: '#FCA5A5' },
};

export function SequenceTeintes({ onOuvrir }: { onOuvrir: (id: string) => void }) {
  const qc = useQueryClient();
  const { data: sites } = useSites();
  const [siteId, setSiteId] = useState('');
  const { data, isLoading } = useSequenceTeintes(siteId || undefined);
  const [envoi, setEnvoi] = useState<string | null>(null);
  const postes: any[] = data || [];

  const appliquer = async (p: any) => {
    if (!window.confirm(`Appliquer l'ordre proposé sur ${p.code} ? Les dates prévues des ${p.propose.ordre.length} OF sont recalculées.`)) return;
    setEnvoi(p.posteId);
    try {
      await api.put('/planification/teintes/appliquer', { posteChargeId: p.posteId, ofIds: p.propose.ordre });
      ['teintes', 'ordres-fabrication'].forEach(k => qc.invalidateQueries({ queryKey: [k] }));
    } catch (e) { alert(messageErreur(e)); }
    setEnvoi(null);
  };

  const ligneOrdre = (p: any, cle: 'actuel' | 'propose') => {
    const parId = new Map(p.ofs.map((o: any) => [o.id, o]));
    const b = p[cle];
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
        {p.couleurDepart && !p.enCours && (
          <span title={`Dernière couleur passée : ${p.couleurDepart.libelle}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, opacity: 0.6, fontSize: '0.72rem', color: '#94A3B8' }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: p.couleurDepart.hex, border: '1px dashed #94A3B8' }} /> ›
          </span>
        )}
        {b.ordre.map((id: string, i: number) => {
          const o: any = parId.get(id);
          const e = b.etapes[i];
          return (
            <span key={id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {i > 0 && <span title={e?.difficulte ? `${DIFFICULTE[e.difficulte].label} : ${e.minutes} min, ${e.purgeKg} kg` : 'Même couleur : pas de purge'}
                style={{ color: e?.difficulte ? DIFFICULTE[e.difficulte].couleur : '#3A6278', fontSize: '0.75rem' }}>{e?.difficulte ? `›${e.minutes}′` : '›'}</span>}
              <span onClick={() => onOuvrir(o.id)} title={`${o.reference} — ${o.article} × ${fmtQte(o.quantitePrevue)}${o.statut === 'EN_COURS' ? ' (en cours)' : ''}`} style={{
                display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px 3px 4px', borderRadius: 14, cursor: 'pointer',
                background: 'rgba(255,255,255,0.03)', border: `1px solid ${o.statut === 'EN_COURS' ? '#4ADE80' : 'rgba(79,195,247,0.12)'}`,
              }}>
                <span style={{ width: 16, height: 16, borderRadius: '50%', background: o.hex, border: '1px solid rgba(255,255,255,0.35)' }} />
                <span style={{ color: '#C4DCF0', fontSize: '0.75rem' }}>{o.couleurLibelle}</span>
                <span style={{ color: '#5A7A90', fontSize: '0.7rem' }}>{o.reference.replace(/^OF-\d{4}-0*/, '#')}</span>
              </span>
            </span>
          );
        })}
      </div>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap' }}>
        <Select value={siteId} onChange={setSiteId} placeholder="Tous les sites" options={(sites || []).map((s: any) => ({ value: s.id, label: s.code }))} />
        <span style={styles.sous}>
          OF de produits colorés à faire, groupés par presse (poste de la 1re opération). Passer du clair au foncé demande peu de purge ;
          du foncé au clair, beaucoup plus. Temps et purge par changement : Référentiels › Postes de charge.
        </span>
      </div>
      {isLoading && <div style={{ color: '#3A6278' }}>Chargement…</div>}
      {!isLoading && !postes.length && <div style={styles.info}>Aucun OF de produit coloré à planifier (articles avec une couleur : Référentiels › Articles › 🎨 Couleurs).</div>}
      {postes.map(p => (
        <div key={p.posteId} style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(79,195,247,0.1)', borderRadius: '12px', padding: '14px', marginBottom: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
            <b style={{ color: '#C4DCF0' }}>{p.code}</b><span style={styles.sous}>{p.libelle}</span>
            <span style={styles.sous}>· changement : {p.tempsChangement} min / {p.purgeKg} kg (vers plus foncé)</span>
            {!p.tempsChangement && !p.purgeKg && <Badge variant="warning">temps de changement non renseigné</Badge>}
            <span style={{ marginLeft: 'auto' }}>
              {p.gainMinutes > 0 || p.gainPurgeKg > 0
                ? <Button size="sm" disabled={envoi === p.posteId} onClick={() => appliquer(p)}>Appliquer l'ordre proposé</Button>
                : <Badge variant="success">Ordre optimal</Badge>}
            </span>
          </div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
            <tbody>
              {(['actuel', 'propose'] as const).map(k => (
                <tr key={k} style={{ borderTop: '1px solid rgba(79,195,247,0.06)' }}>
                  <td style={{ width: 110, padding: '8px 6px', color: k === 'propose' ? '#4FC3F7' : '#94A3B8', fontWeight: 700, verticalAlign: 'top' }}>{k === 'actuel' ? 'Ordre prévu' : 'Proposé'}</td>
                  <td style={{ padding: '8px 6px' }}>{ligneOrdre(p, k)}</td>
                  <td style={{ width: 210, padding: '8px 6px', textAlign: 'right', color: '#C4DCF0', verticalAlign: 'top' }}>
                    {p[k].changements} changement{p[k].changements > 1 ? 's' : ''} · <b>{p[k].minutes} min</b> · {p[k].purgeKg} kg purgés
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {(p.gainMinutes > 0 || p.gainPurgeKg > 0) && (
            <div style={{ color: '#4ADE80', fontSize: '0.82rem', marginTop: 6 }}>Gain : {p.gainMinutes} min de changement et {p.gainPurgeKg} kg de matière purgée en moins.</div>
          )}
        </div>
      ))}
    </div>
  );
}
