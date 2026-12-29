import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import {
  useOperationsOf, useGenererOperations, useActionOperation,
  useTerminerOperation, useMotifs,
} from '../../hooks/useProduction';
import { Table, Badge, Button, Modal, Select, FormField, Input } from '../../components/ui';

// ═══════════════════════════════════════════════════════════════════════════
// Onglet « Opérations » de l'OF : suivi opération par opération
// ═══════════════════════════════════════════════════════════════════════════

const STATUT_OP: Record<string, { label: string; variant: any }> = {
  A_FAIRE:   { label: 'À faire',   variant: 'neutral' },
  EN_COURS:  { label: 'En cours',  variant: 'warning' },
  SUSPENDUE: { label: 'Suspendue', variant: 'danger' },
  TERMINEE:  { label: 'Terminée',  variant: 'success' },
};

const fmtMin = (m: any) => {
  const v = Number(m || 0);
  if (!v) return '—';
  return v >= 60 ? `${Math.floor(v / 60)} h ${String(Math.round(v % 60)).padStart(2, '0')}` : `${Math.round(v)} min`;
};

const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

export default function OfOperationsTab({ of }: { of: any }) {
  const ofId = of.id;
  const { data, isLoading } = useOperationsOf(ofId);
  const { data: motifs } = useMotifs('REBUT');
  const generer = useGenererOperations(ofId);
  const action = useActionOperation(ofId);
  const terminer = useTerminerOperation(ofId);

  const qc = useQueryClient();
  const [opATerminer, setOpATerminer] = useState<any | null>(null);
  // Choix de l'opérateur (démarrage ou changement) : qui fait l'opération
  const [choixOp, setChoixOp] = useState<{ op: any; mode: 'demarrer' | 'changer' } | null>(null);
  const [candidats, setCandidats] = useState<any[]>([]);
  const [tous, setTous] = useState<any[]>([]);
  const [operateurId, setOperateurId] = useState('');
  const [enCoursEnvoi, setEnCoursEnvoi] = useState(false);
  const [form, setForm] = useState({ qteBonne: '', qteRebut: '0', motifRebutId: '', tempsReelMin: '', commentaire: '' });

  const operations: any[] = data?.operations || [];
  const prog = data?.progression;
  const ofActif = ['VALIDE', 'LANCE', 'EN_COURS'].includes(of.statut);
  const peutGenerer = operations.length === 0 && !!of.gammeId && ['LANCE', 'EN_COURS', 'SUSPENDU'].includes(of.statut);

  const motifOptions = (motifs || []).map((m: any) => ({ value: m.id, label: m.libelle }));

  const executer = async (opId: string, a: 'demarrer' | 'suspendre' | 'reprendre') => {
    try { await action.mutateAsync({ opId, action: a }); } catch (e) { alert(messageErreur(e)); }
  };

  const ouvrirChoix = async (op: any, mode: 'demarrer' | 'changer') => {
    setChoixOp({ op, mode });
    setCandidats([]);
    setOperateurId(op.operateurId || '');
    const params = op.machineId ? { machineId: op.machineId } : { posteChargeId: op.posteChargeId };
    const [c, moi, ref] = await Promise.all([
      api.get('/rh/candidats', { params }).then(r => r.data).catch(() => []),
      api.get('/rh/moi').then(r => r.data).catch(() => null),
      api.get('/rh/referentiels').then(r => r.data).catch(() => null),
    ]);
    setCandidats(c);
    setTous(ref?.employes || []);
    if (!op.operateurId) {
      const monId = moi?.employe?.id;
      setOperateurId(monId && c.some((x: any) => x.id === monId && x.disponible) ? monId : (c.find((x: any) => x.disponible)?.id || monId || ''));
    }
  };

  const validerChoix = async (forcer = false): Promise<void> => {
    if (!choixOp) return;
    setEnCoursEnvoi(true);
    try {
      const url = choixOp.mode === 'demarrer' ? `/of-operations/${choixOp.op.id}/demarrer` : `/of-operations/${choixOp.op.id}/operateur`;
      await api.put(url, { operateurId: operateurId || (choixOp.mode === 'changer' ? null : undefined), forcer: forcer || undefined });
      qc.invalidateQueries({ queryKey: ['ordres-fabrication'] });
      setChoixOp(null);
    } catch (e: any) {
      const d = e?.response?.data;
      const conf = e?.response?.status === 409 && (d?.confirmable || d?.message?.confirmable);
      const texte = typeof d?.message === 'string' ? d.message : d?.message?.message;
      if (conf && !forcer && window.confirm(`⚠️ ${texte}\n\nContinuer quand même ?`)) { setEnCoursEnvoi(false); return validerChoix(true); }
      if (!conf) alert(messageErreur(e));
    } finally { setEnCoursEnvoi(false); }
  };

  const ouvrirTerminer = (op: any) => {
    // Quantité proposée : sortie de l'opération précédente, sinon quantité lancée
    const precedente = [...operations].reverse().find(o => o.numeroOp < op.numeroOp && o.statut === 'TERMINEE');
    const lancee = Number(of.quantiteLancee || 0);
    // Pièces comptées par l'automate pendant l'opération : prioritaires sur la proposition théorique
    const comptees = op.statut === 'EN_COURS' && Number(op.qteBonne) + Number(op.qteRebut) > 0;
    const proposee = comptees ? Number(op.qteBonne)
      : precedente ? Number(precedente.qteBonne) : (lancee > 0 ? lancee : Number(of.quantitePrevue));
    setForm({ qteBonne: String(proposee), qteRebut: comptees ? String(Number(op.qteRebut)) : '0', motifRebutId: '', tempsReelMin: '', commentaire: '' });
    setOpATerminer(op);
  };

  const validerTerminer = async () => {
    const qteRebut = Number(form.qteRebut || 0);
    if (form.qteBonne === '' || Number(form.qteBonne) < 0) return alert('Saisir la quantité bonne');
    if (qteRebut > 0 && !form.motifRebutId) return alert('Choisir un motif de rebut');
    try {
      await terminer.mutateAsync({
        opId: opATerminer.id,
        data: {
          qteBonne: Number(form.qteBonne),
          qteRebut,
          motifRebutId: qteRebut > 0 ? form.motifRebutId : undefined,
          tempsReelMin: form.tempsReelMin !== '' ? Number(form.tempsReelMin) : undefined,
          commentaire: form.commentaire || undefined,
        },
      });
      setOpATerminer(null);
    } catch (e) { alert(messageErreur(e)); }
  };

  if (isLoading) return <div style={{ color: '#5A7A90', padding: '12px' }}>Chargement…</div>;

  if (operations.length === 0) {
    return (
      <div style={{ background: 'rgba(255,255,255,0.02)', borderRadius: '8px', padding: '16px', color: '#5A7A90', fontSize: '0.875rem' }}>
        {of.statut === 'PLANIFIE' && 'Les opérations seront préparées depuis la gamme lorsque le détail du brouillon sera complété.'}
        {of.statut === 'VALIDE' && 'Les opérations seront créées automatiquement au lancement de l\'OF, à partir de sa gamme.'}
        {!['PLANIFIE', 'VALIDE'].includes(of.statut) && !of.gammeId && 'Cet OF n\'a pas de gamme : aucune opération à suivre.'}
        {peutGenerer && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span>Cet OF a été lancé avant la mise en place du suivi par opération.</span>
            <Button size="sm" disabled={generer.isPending}
              onClick={async () => { try { await generer.mutateAsync(); } catch (e) { alert(messageErreur(e)); } }}>
              Générer les opérations depuis la gamme
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      {/* Progression */}
      {prog && (
        <div style={{ marginBottom: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#5A7A90', marginBottom: '6px' }}>
            <span>{prog.terminees} / {prog.total} opérations terminées{prog.enCours ? ` · ${prog.enCours} en cours` : ''}</span>
            <span>Temps prévu {fmtMin(prog.tempsPrevuMin)} · réel {fmtMin(prog.tempsReelMin)}</span>
          </div>
          <div style={{ height: '6px', background: 'rgba(255,255,255,0.05)', borderRadius: '3px', overflow: 'hidden' }}>
            <div style={{ width: `${prog.pourcentage}%`, height: '100%', background: '#4ADE80', transition: 'width 0.3s' }} />
          </div>
        </div>
      )}

      <Table data={operations} emptyText="Aucune opération"
        columns={[
          { key: 'numeroOp', header: 'Op.', width: '60px',
            render: (r: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontWeight: 700 }}>{r.numeroOp}</span> },
          { key: 'libelle', header: 'Opération',
            render: (r: any) => (
              <div>
                <div style={{ color: '#C4DCF0' }}>{r.libelle}</div>
                <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>
                  {r.posteCharge?.code}{r.machine ? ` · ${r.machine.code}` : ''}
                </div>
              </div>
            )},
          { key: 'operateur', header: 'Opérateur', width: '150px',
            render: (r: any) => (
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                {r.operateur
                  ? <span style={{ color: '#C4DCF0', fontSize: '0.8rem' }}>👷 {r.operateur.prenom} {r.operateur.nom}</span>
                  : <span style={{ color: r.statut === 'A_FAIRE' ? '#2D4A5E' : '#FB923C', fontSize: '0.8rem' }}>{r.statut === 'A_FAIRE' ? '—' : 'non déclaré'}</span>}
                {ofActif && r.statut !== 'TERMINEE' && (
                  <button title="Changer l'opérateur" onClick={() => ouvrirChoix(r, 'changer')}
                    style={{ background: 'none', border: 'none', color: '#4FC3F7', cursor: 'pointer', fontSize: '0.8rem', padding: 0 }}>✎</button>
                )}
              </span>
            )},
          { key: 'temps', header: 'Prévu / réel', width: '120px',
            render: (r: any) => {
              const depasse = Number(r.tempsReelMin) > Number(r.tempsPrevuMin) && Number(r.tempsPrevuMin) > 0;
              return <span style={{ fontSize: '0.8rem', color: '#5A7A90' }}>
                {fmtMin(r.tempsPrevuMin)} / <span style={{ color: depasse ? '#FCD34D' : '#C4DCF0' }}>{fmtMin(r.tempsReelMin)}</span>
              </span>;
            }},
          { key: 'qte', header: 'Bonnes / rebut', width: '120px',
            render: (r: any) => (r.statut === 'TERMINEE' || Number(r.qteBonne) + Number(r.qteRebut) > 0)
              ? <span title={r.statut === 'TERMINEE' ? undefined : 'Comptage automate en cours'}>
                  {r.statut !== 'TERMINEE' && <span style={{ color: '#4FC3F7', fontSize: '0.7rem' }}>⟳ </span>}<span style={{ color: '#4ADE80', fontWeight: 600 }}>{Number(r.qteBonne)}</span>
                  <span style={{ color: '#3A6278' }}> / </span>
                  <span style={{ color: Number(r.qteRebut) > 0 ? '#FCA5A5' : '#3A6278' }}>{Number(r.qteRebut)}</span></span>
              : <span style={{ color: '#2D4A5E' }}>—</span> },
          { key: 'statut', header: 'Statut', width: '100px',
            render: (r: any) => <Badge variant={STATUT_OP[r.statut]?.variant}>{STATUT_OP[r.statut]?.label || r.statut}</Badge> },
          { key: 'actions', header: '', width: '190px',
            render: (r: any) => !ofActif ? null : (
              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                {r.statut === 'A_FAIRE' && <Button size="sm" variant="secondary" onClick={() => ouvrirChoix(r, 'demarrer')}>▶ Démarrer</Button>}
                {r.statut === 'EN_COURS' && <Button size="sm" variant="ghost" onClick={() => executer(r.id, 'suspendre')}>⏸</Button>}
                {r.statut === 'SUSPENDUE' && <Button size="sm" variant="secondary" onClick={() => executer(r.id, 'reprendre')}>▶ Reprendre</Button>}
                {['A_FAIRE', 'EN_COURS'].includes(r.statut) && <Button size="sm" onClick={() => ouvrirTerminer(r)}>✓ Terminer</Button>}
              </div>
            )},
        ]}
      />

      {choixOp && (
        <Modal title={`${choixOp.mode === 'demarrer' ? 'Démarrer' : 'Opérateur de'} l'opération ${choixOp.op.numeroOp} — ${choixOp.op.libelle}`} onClose={() => setChoixOp(null)}>
          <div style={{ fontSize: '0.8rem', color: '#5A7A90', marginBottom: 10 }}>
            Qui réalise l'opération sur {choixOp.op.machine?.code || choixOp.op.posteCharge?.code} ?
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 12 }}>
            {candidats.map((c: any) => (
              <div key={c.id} onClick={() => setOperateurId(c.id)} style={{
                display: 'flex', gap: 8, alignItems: 'center', padding: '7px 10px', borderRadius: 8, cursor: 'pointer',
                background: operateurId === c.id ? 'rgba(79,195,247,0.12)' : 'rgba(255,255,255,0.02)',
                border: `1px solid ${operateurId === c.id ? 'rgba(79,195,247,0.4)' : 'rgba(79,195,247,0.06)'}`, opacity: c.disponible ? 1 : 0.55,
              }}>
                <span style={{ color: '#C4DCF0', fontWeight: 600, flex: 1 }}>{c.prenom} {c.nom} <span style={{ color: '#3A6278', fontWeight: 400 }}>· {c.matricule}</span></span>
                <Badge variant={c.expiree ? 'danger' : c.niveau === 'APPRENTI' ? 'warning' : 'success'}>{c.niveau}{c.expiree ? ' expirée' : ''}</Badge>
                {c.absence && <Badge variant="danger">{c.absence}</Badge>}
              </div>
            ))}
            {!candidats.length && <div style={{ color: '#FB923C', fontSize: '0.8rem' }}>Personne n'est habilité sur cette machine / ce poste.</div>}
          </div>
          <FormField label="Ou une autre personne">
            <Select value={operateurId} onChange={setOperateurId} placeholder="— sans opérateur —"
              options={tous.map((e: any) => ({ value: e.id, label: `${e.nom} ${e.prenom} · ${e.matricule}${candidats.some((c: any) => c.id === e.id) ? '' : ' (non habilité)'}` }))} />
          </FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setChoixOp(null)}>Annuler</Button>
            <Button onClick={() => validerChoix()} disabled={enCoursEnvoi}>{choixOp.mode === 'demarrer' ? '▶ Démarrer' : 'Enregistrer'}</Button>
          </div>
        </Modal>
      )}

      {opATerminer && (
        <Modal title={`Terminer l'opération ${opATerminer.numeroOp} — ${opATerminer.libelle}`} onClose={() => setOpATerminer(null)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Quantité bonne" required>
              <Input value={form.qteBonne} onChange={v => setForm(f => ({ ...f, qteBonne: v }))} type="number" />
            </FormField>
            <FormField label="Quantité rebut">
              <Input value={form.qteRebut} onChange={v => setForm(f => ({ ...f, qteRebut: v }))} type="number" />
            </FormField>
          </div>
          {Number(form.qteRebut) > 0 && (
            <FormField label="Motif du rebut" required>
              <Select value={form.motifRebutId} onChange={v => setForm(f => ({ ...f, motifRebutId: v }))} options={motifOptions} placeholder="Sélectionner..." />
            </FormField>
          )}
          <FormField label="Temps réel (min)">
            <Input value={form.tempsReelMin} onChange={v => setForm(f => ({ ...f, tempsReelMin: v }))} type="number"
              placeholder={opATerminer.dateDebutReelle ? 'Calculé depuis le démarrage si vide' : 'Optionnel'} />
          </FormField>
          <FormField label="Commentaire">
            <Input value={form.commentaire} onChange={v => setForm(f => ({ ...f, commentaire: v }))} />
          </FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setOpATerminer(null)}>Annuler</Button>
            <Button onClick={validerTerminer} disabled={terminer.isPending}>Terminer l'opération</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
