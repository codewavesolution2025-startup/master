import { useState, useEffect } from 'react';
import { useArrets, useDeclarerArret, useTerminerArret, useRequalifierArret } from '../../hooks/useArrets';
import { useMotifs, useOrdresFabrication } from '../../hooks/useProduction';
import { useMachines } from '../../hooks/useRessources';
import { usePostesCharge } from '../../hooks/useReferentiels';
import { Table, Badge, Button, Modal, Select, FormField, Input, KpiCard } from '../../components/ui';

// ═══════════════════════════════════════════════════════════════════════════
// Arrêts machine : déclaration, suivi des arrêts en cours, clôture
// ═══════════════════════════════════════════════════════════════════════════

const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

/** Valeur pour <input type="datetime-local"> à l'heure locale */
const maintenantLocal = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const versIso = (v: string) => (v ? new Date(v).toISOString() : undefined);

const dureeMin = (a: any, now: number) => {
  const fin = a.dateFin ? new Date(a.dateFin).getTime() : now;
  return Math.max(0, Math.round((fin - new Date(a.dateDebut).getTime()) / 60000));
};
const fmtDuree = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`);
const fmtDate = (d: string) => new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export default function ArretsPage() {
  const [periode, setPeriode] = useState('7');
  const [posteFilter, setPosteFilter] = useState('');
  const { data: arrets, isLoading } = useArrets({ periode, posteChargeId: posteFilter || undefined });
  const { data: postes } = usePostesCharge();
  const { data: motifs } = useMotifs('ARRET');
  const { data: ofsData } = useOrdresFabrication({ statut: 'EN_COURS' });
  const declarer = useDeclarerArret();
  const terminer = useTerminerArret();
  const requalifier = useRequalifierArret();
  const [aQualifier, setAQualifier] = useState<any>(null);
  const [qualif, setQualif] = useState({ motifId: '', commentaire: '' });

  // Rafraîchit les durées des arrêts en cours chaque minute
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);

  const vide = { posteChargeId: '', machineId: '', motifId: '', ofId: '', dateDebut: '', dateFin: '', commentaire: '' };
  const [showDeclarer, setShowDeclarer] = useState(false);
  const [form, setForm] = useState(vide);
  const set = (k: string) => (v: string) => setForm(f => ({ ...f, [k]: v }));
  const { data: machinesPoste } = useMachines({ posteChargeId: form.posteChargeId || undefined });

  const liste: any[] = arrets || [];
  const enCours = liste.filter(a => !a.dateFin);
  const dureeTotale = liste.reduce((s, a) => s + dureeMin(a, now), 0);
  const parMotif = liste.reduce((acc: Record<string, number>, a) => {
    const k = a.motif?.libelle || '—'; acc[k] = (acc[k] || 0) + dureeMin(a, now); return acc;
  }, {});
  const motifPrincipal = Object.entries(parMotif).sort((a, b) => b[1] - a[1])[0];
  const nonQualifies = liste.filter(a => a.motif?.code === 'AUTO_NQ').length;

  const posteOptions = (postes || []).map((p: any) => ({ value: p.id, label: `${p.code} — ${p.libelle}` }));
  const machineOptions = form.posteChargeId
    ? (machinesPoste || []).map((m: any) => ({ value: m.id, label: `${m.code} — ${m.nom}` }))
    : [];
  const motifOptions = (motifs || []).map((m: any) => ({ value: m.id, label: m.libelle }));
  const ofOptions = (ofsData?.data || []).map((o: any) => ({ value: o.id, label: `${o.reference} — ${o.article?.reference}` }));

  const enregistrer = async () => {
    try {
      await declarer.mutateAsync({
        posteChargeId: form.posteChargeId,
        machineId: form.machineId || undefined,
        motifId: form.motifId,
        ofId: form.ofId || undefined,
        dateDebut: versIso(form.dateDebut),
        dateFin: versIso(form.dateFin),
        commentaire: form.commentaire || undefined,
      });
      setShowDeclarer(false);
    } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Arrêts machine</h1>
          <p className="page-subtitle">Déclaration et suivi des arrêts — alimente le TRS réel</p>
        </div>
        <Button onClick={() => { setForm({ ...vide, posteChargeId: posteFilter, dateDebut: maintenantLocal() }); setShowDeclarer(true); }}>
          + Déclarer un arrêt
        </Button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="Arrêts en cours" value={enCours.length} variant={enCours.length ? 'danger' : 'success'} icon="⛔" />
        <KpiCard label="Arrêts sur la période" value={liste.length} variant="neutral" icon="📋" />
        <KpiCard label="Durée totale" value={fmtDuree(dureeTotale)} variant="warning" icon="⏱" />
        <KpiCard label="1er motif" value={motifPrincipal ? motifPrincipal[0] : '—'} variant="accent" icon="📊" />
        {nonQualifies > 0 && <KpiCard label="À qualifier (automate)" value={nonQualifies} variant="warning" icon="🤖" />}
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <Select value={posteFilter} onChange={setPosteFilter} options={posteOptions} placeholder="Tous les postes" />
        <Select value={periode} onChange={setPeriode} options={[
          { value: '1', label: 'Aujourd\'hui' }, { value: '7', label: '7 jours' },
          { value: '30', label: '30 jours' }, { value: '90', label: '90 jours' },
        ]} />
      </div>

      <Table loading={isLoading} data={liste} emptyText="Aucun arrêt sur la période"
        columns={[
          { key: 'statut', header: '', width: '100px',
            render: (r: any) => r.dateFin ? <Badge variant="neutral">Terminé</Badge> : <Badge variant="danger">En cours</Badge> },
          { key: 'poste', header: 'Poste / machine',
            render: (r: any) => (
              <div>
                <div style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{r.posteCharge?.code}</div>
                <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{r.machine ? `${r.machine.code} — ${r.machine.nom}` : 'Poste entier'}</div>
              </div>
            )},
          { key: 'motif', header: 'Motif', width: '230px',
            render: (r: any) => (
              <div>
                <div style={{ color: r.motif?.code === 'AUTO_NQ' ? '#FCD34D' : '#C4DCF0', display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {r.motif?.libelle}
                  {r.source === 'AUTOMATE' && <Badge variant="info">Automate</Badge>}
                </div>
                {r.codeAlarme && <div style={{ color: '#FCA5A5', fontSize: '0.75rem' }}>⚠ {r.codeAlarme}</div>}
                {r.commentaire && <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{r.commentaire}</div>}
              </div>
            )},
          { key: 'of', header: 'OF', width: '130px',
            render: (r: any) => r.of ? <span style={{ fontFamily: 'monospace', fontSize: '0.8rem', color: '#5A7A90' }}>{r.of.reference}</span> : <span style={{ color: '#2D4A5E' }}>—</span> },
          { key: 'dates', header: 'Début → fin', width: '190px',
            render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{fmtDate(r.dateDebut)} → {r.dateFin ? fmtDate(r.dateFin) : '…'}</span> },
          { key: 'duree', header: 'Durée', width: '90px',
            render: (r: any) => <span style={{ color: r.dateFin ? '#C4DCF0' : '#FCA5A5', fontWeight: 600 }}>{fmtDuree(dureeMin(r, now))}</span> },
          { key: 'actions', header: '', width: '190px',
            render: (r: any) => (
              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                {r.source === 'AUTOMATE' && (
                  <Button size="sm" variant={r.motif?.code === 'AUTO_NQ' ? 'secondary' : 'ghost'}
                    onClick={() => { setQualif({ motifId: r.motif?.code === 'AUTO_NQ' ? '' : r.motifId, commentaire: '' }); setAQualifier(r); }}>
                    {r.motif?.code === 'AUTO_NQ' ? 'Qualifier' : 'Motif'}
                  </Button>
                )}
                {!r.dateFin && (
                  <Button size="sm" onClick={async () => {
                    try { await terminer.mutateAsync({ id: r.id }); } catch (e) { alert(messageErreur(e)); }
                  }}>■ Terminer</Button>
                )}
              </div>
            )},
        ]}
      />

      {aQualifier && (
        <Modal title="Qualifier l'arrêt" onClose={() => setAQualifier(null)} width="520px">
          <p style={{ color: '#5A7A90', fontSize: '0.85rem', margin: '0 0 12px' }}>
            {aQualifier.machine?.code} — arrêt du {fmtDate(aQualifier.dateDebut)} ({fmtDuree(dureeMin(aQualifier, now))}), détecté par l'automate
            {aQualifier.codeAlarme ? ` (alarme ${aQualifier.codeAlarme})` : ''}.
          </p>
          <FormField label="Motif réel" required>
            <Select value={qualif.motifId} onChange={v => setQualif(q => ({ ...q, motifId: v }))}
              options={motifOptions.filter((o: any) => (motifs || []).find((m: any) => m.id === o.value)?.code !== 'AUTO_NQ')} placeholder="Sélectionner…" />
          </FormField>
          <FormField label="Commentaire"><Input value={qualif.commentaire} onChange={v => setQualif(q => ({ ...q, commentaire: v }))} /></FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setAQualifier(null)}>Annuler</Button>
            <Button disabled={!qualif.motifId || requalifier.isPending} onClick={async () => {
              try {
                await requalifier.mutateAsync({ id: aQualifier.id, data: { motifId: qualif.motifId, commentaire: qualif.commentaire || undefined } });
                setAQualifier(null);
              } catch (e) { alert(messageErreur(e)); }
            }}>Enregistrer</Button>
          </div>
        </Modal>
      )}

      {showDeclarer && (
        <Modal title="Déclarer un arrêt" onClose={() => setShowDeclarer(false)} width="600px">
          <FormField label="Poste de charge" required>
            <Select value={form.posteChargeId} onChange={v => setForm(f => ({ ...f, posteChargeId: v, machineId: '' }))} options={posteOptions} placeholder="Sélectionner…" />
          </FormField>
          <FormField label="Machine">
            <Select value={form.machineId} onChange={set('machineId')} options={machineOptions}
              placeholder={!form.posteChargeId ? 'Choisir d\'abord un poste' : machineOptions.length ? 'Poste entier' : 'Aucune machine sur ce poste'} />
          </FormField>
          <FormField label="Motif" required>
            <Select value={form.motifId} onChange={set('motifId')} options={motifOptions} placeholder="Sélectionner…" />
          </FormField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Début" required><Input value={form.dateDebut} onChange={set('dateDebut')} type="datetime-local" /></FormField>
            <FormField label="Fin (vide = en cours)"><Input value={form.dateFin} onChange={set('dateFin')} type="datetime-local" /></FormField>
          </div>
          <FormField label="OF impacté">
            <Select value={form.ofId} onChange={set('ofId')} options={ofOptions} placeholder="Aucun" />
          </FormField>
          <FormField label="Commentaire"><Input value={form.commentaire} onChange={set('commentaire')} /></FormField>
          <p style={{ color: '#3A6278', fontSize: '0.78rem', margin: '0 0 12px' }}>
            Un arrêt « Panne machine » en cours passe la machine en panne ; « Maintenance préventive » la passe en maintenance. Elle redevient disponible à la fin de l'arrêt.
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setShowDeclarer(false)}>Annuler</Button>
            <Button disabled={declarer.isPending || !form.posteChargeId || !form.motifId || !form.dateDebut} onClick={enregistrer}>Déclarer</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
