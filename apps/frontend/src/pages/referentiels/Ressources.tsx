import { useState } from 'react';
import {
  useSyntheseRessources, useAteliers, useCreateAtelier, useRattacherPoste,
  useTypesMachine, useCreateTypeMachine, useMachines, useCreateMachine, useChangerEtatMachine,
} from '../../hooks/useRessources';
import { useSites, usePostesCharge } from '../../hooks/useReferentiels';
import { Table, Badge, Button, Modal, Select, FormField, Input, KpiCard } from '../../components/ui';

// ═══════════════════════════════════════════════════════════════════════════
// Ateliers & machines — Site → Atelier → Poste de charge → Machine
// ═══════════════════════════════════════════════════════════════════════════

const ETATS = [
  { value: 'DISPONIBLE', label: 'Disponible' },
  { value: 'EN_PANNE', label: 'En panne' },
  { value: 'MAINTENANCE', label: 'Maintenance' },
  { value: 'HORS_SERVICE', label: 'Hors service' },
];
const ETAT_VARIANT: Record<string, any> = {
  DISPONIBLE: 'success', EN_PANNE: 'danger', MAINTENANCE: 'warning', HORS_SERVICE: 'neutral',
};
const libelleEtat = (e: string) => ETATS.find(x => x.value === e)?.label || e;

const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

const mono = { fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' } as const;

// ── Onglet Ateliers ─────────────────────────────────────────────────────────
function OngletAteliers() {
  const { data: sites } = useSites();
  const [siteFilter, setSiteFilter] = useState('');
  const { data: ateliers, isLoading } = useAteliers(siteFilter || undefined);
  const { data: postes } = usePostesCharge();
  const creer = useCreateAtelier();
  const rattacher = useRattacherPoste();

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ code: '', nom: '', siteId: '', type: '' });
  const [rattache, setRattache] = useState<any | null>(null);
  const [posteChoisi, setPosteChoisi] = useState('');

  const siteOptions = (sites || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.nom}` }));
  const set = (k: string) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const postesRattachables = rattache
    ? (postes || []).filter((p: any) => p.siteId === rattache.siteId && p.atelierId !== rattache.id)
    : [];

  return (
    <>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Select value={siteFilter} onChange={setSiteFilter} options={siteOptions} placeholder="Tous les sites" />
        <Button onClick={() => { setForm({ code: '', nom: '', siteId: siteFilter, type: '' }); setShowCreate(true); }}>+ Nouvel atelier</Button>
      </div>

      <Table loading={isLoading} data={ateliers || []} emptyText="Aucun atelier"
        columns={[
          { key: 'code', header: 'Code', width: '150px', render: (r: any) => <span style={mono}>{r.code}</span> },
          { key: 'nom', header: 'Atelier',
            render: (r: any) => (
              <div>
                <div style={{ color: '#C4DCF0' }}>{r.nom}</div>
                <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>
                  {(r.postes || []).map((p: any) => p.code).join(' · ') || 'Aucun poste rattaché'}
                </div>
              </div>
            )},
          { key: 'site', header: 'Site', width: '110px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{r.site?.code}</span> },
          { key: 'nbPostes', header: 'Postes', width: '80px', render: (r: any) => <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{r.nbPostes}</span> },
          { key: 'nbMachines', header: 'Machines', width: '90px', render: (r: any) => <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{r.nbMachines}</span> },
          { key: 'actif', header: 'Statut', width: '80px', render: (r: any) => r.actif ? <Badge variant="success">Actif</Badge> : <Badge variant="neutral">Inactif</Badge> },
          { key: 'actions', header: '', width: '150px',
            render: (r: any) => <Button size="sm" variant="secondary" onClick={() => { setPosteChoisi(''); setRattache(r); }}>+ Rattacher un poste</Button> },
        ]}
      />

      {showCreate && (
        <Modal title="Nouvel atelier" onClose={() => setShowCreate(false)}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Code" required><Input value={form.code} onChange={set('code')} placeholder="ATL-USINAGE" /></FormField>
            <FormField label="Type"><Input value={form.type} onChange={set('type')} placeholder="Usinage, Assemblage…" /></FormField>
            <div style={{ gridColumn: '1 / -1' }}>
              <FormField label="Nom" required><Input value={form.nom} onChange={set('nom')} placeholder="Atelier usinage" /></FormField>
            </div>
            <div style={{ gridColumn: '1 / -1' }}>
              <FormField label="Site" required><Select value={form.siteId} onChange={set('siteId')} options={siteOptions} placeholder="Sélectionner un site" /></FormField>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Annuler</Button>
            <Button disabled={creer.isPending} onClick={async () => {
              try { await creer.mutateAsync({ ...form, type: form.type || undefined }); setShowCreate(false); }
              catch (e) { alert(messageErreur(e)); }
            }}>Créer</Button>
          </div>
        </Modal>
      )}

      {rattache && (
        <Modal title={`Rattacher un poste à ${rattache.nom}`} onClose={() => setRattache(null)}>
          <FormField label="Poste de charge (même site)" required>
            <Select value={posteChoisi} onChange={setPosteChoisi}
              options={postesRattachables.map((p: any) => ({ value: p.id, label: `${p.code} — ${p.libelle}` }))}
              placeholder={postesRattachables.length ? 'Sélectionner…' : 'Aucun autre poste sur ce site'} />
          </FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setRattache(null)}>Annuler</Button>
            <Button disabled={!posteChoisi || rattacher.isPending} onClick={async () => {
              try { await rattacher.mutateAsync({ atelierId: rattache.id, posteChargeId: posteChoisi }); setRattache(null); }
              catch (e) { alert(messageErreur(e)); }
            }}>Rattacher</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

// ── Onglet Machines ─────────────────────────────────────────────────────────
function OngletMachines() {
  const [etatFilter, setEtatFilter] = useState('');
  const [atelierFilter, setAtelierFilter] = useState('');
  const { data: machines, isLoading } = useMachines({ etat: etatFilter || undefined, atelierId: atelierFilter || undefined });
  const { data: ateliers } = useAteliers();
  const { data: types } = useTypesMachine();
  const { data: postes } = usePostesCharge();
  const creer = useCreateMachine();
  const creerType = useCreateTypeMachine();
  const changerEtat = useChangerEtatMachine();

  const vide = { code: '', nom: '', typeMachineId: '', posteChargeId: '', marque: '', modele: '', numSerie: '', dateMiseService: '', coutHoraire: '0' };
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(vide);
  const [nouveauType, setNouveauType] = useState({ code: '', libelle: '' });
  const set = (k: string) => (v: string) => setForm(f => ({ ...f, [k]: v }));

  const atelierOptions = (ateliers || []).map((a: any) => ({ value: a.id, label: `${a.code} — ${a.nom}` }));
  const typeOptions = (types || []).map((t: any) => ({ value: t.id, label: t.libelle }));
  const posteOptions = (postes || []).map((p: any) => ({ value: p.id, label: `${p.code} — ${p.libelle}` }));

  const enregistrer = async () => {
    try {
      let typeMachineId = form.typeMachineId;
      if (!typeMachineId && nouveauType.code && nouveauType.libelle) {
        typeMachineId = (await creerType.mutateAsync(nouveauType)).id;
      }
      await creer.mutateAsync({
        code: form.code, nom: form.nom, typeMachineId,
        posteChargeId: form.posteChargeId || undefined,
        marque: form.marque || undefined, modele: form.modele || undefined, numSerie: form.numSerie || undefined,
        dateMiseService: form.dateMiseService || undefined,
        coutHoraire: Number(form.coutHoraire || 0),
      });
      setShowCreate(false);
    } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <>
      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Select value={atelierFilter} onChange={setAtelierFilter} options={atelierOptions} placeholder="Tous les ateliers" />
          <Select value={etatFilter} onChange={setEtatFilter} options={ETATS} placeholder="Tous les états" />
        </div>
        <Button onClick={() => { setForm(vide); setNouveauType({ code: '', libelle: '' }); setShowCreate(true); }}>+ Nouvelle machine</Button>
      </div>

      <Table loading={isLoading} data={machines || []} emptyText="Aucune machine — commencez par en créer une"
        columns={[
          { key: 'code', header: 'Code', width: '130px', render: (r: any) => <span style={mono}>{r.code}</span> },
          { key: 'nom', header: 'Machine',
            render: (r: any) => (
              <div>
                <div style={{ color: '#C4DCF0' }}>{r.nom}</div>
                <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{[r.typeMachine?.libelle, r.marque, r.modele].filter(Boolean).join(' · ')}</div>
              </div>
            )},
          { key: 'poste', header: 'Poste / atelier', width: '190px',
            render: (r: any) => r.posteCharge
              ? <div><div style={{ color: '#C4DCF0', fontSize: '0.82rem' }}>{r.posteCharge.code}</div>
                  <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{r.posteCharge.atelier?.nom || 'Sans atelier'}</div></div>
              : <span style={{ color: '#3A6278' }}>Non affectée</span> },
          { key: 'coutHoraire', header: 'Coût/h', width: '90px', render: (r: any) => `${Number(r.coutHoraire).toFixed(2)} €` },
          { key: 'etat', header: 'État', width: '120px', render: (r: any) => <Badge variant={ETAT_VARIANT[r.etat]}>{libelleEtat(r.etat)}</Badge> },
          { key: 'changer', header: 'Changer l\'état', width: '160px',
            render: (r: any) => (
              <Select value={r.etat} options={ETATS} onChange={async (etat) => {
                try { await changerEtat.mutateAsync({ id: r.id, etat }); } catch (e) { alert(messageErreur(e)); }
              }} />
            )},
        ]}
      />

      {showCreate && (
        <Modal title="Nouvelle machine" onClose={() => setShowCreate(false)} width="620px">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Code" required><Input value={form.code} onChange={set('code')} placeholder="CNC-01" /></FormField>
            <FormField label="Nom" required><Input value={form.nom} onChange={set('nom')} placeholder="Tour CNC Mazak" /></FormField>
            <div style={{ gridColumn: '1 / -1' }}>
              <FormField label="Type de machine" required>
                <Select value={form.typeMachineId} onChange={set('typeMachineId')} options={typeOptions}
                  placeholder={typeOptions.length ? 'Sélectionner… ou créer ci-dessous' : 'Aucun type — créer ci-dessous'} />
              </FormField>
            </div>
            {!form.typeMachineId && (
              <>
                <FormField label="Nouveau type : code"><Input value={nouveauType.code} onChange={v => setNouveauType(t => ({ ...t, code: v }))} placeholder="TOUR" /></FormField>
                <FormField label="Nouveau type : libellé"><Input value={nouveauType.libelle} onChange={v => setNouveauType(t => ({ ...t, libelle: v }))} placeholder="Tour" /></FormField>
              </>
            )}
            <div style={{ gridColumn: '1 / -1' }}>
              <FormField label="Poste de charge"><Select value={form.posteChargeId} onChange={set('posteChargeId')} options={posteOptions} placeholder="Non affectée" /></FormField>
            </div>
            <FormField label="Marque"><Input value={form.marque} onChange={set('marque')} /></FormField>
            <FormField label="Modèle"><Input value={form.modele} onChange={set('modele')} /></FormField>
            <FormField label="N° de série"><Input value={form.numSerie} onChange={set('numSerie')} /></FormField>
            <FormField label="Mise en service"><Input value={form.dateMiseService} onChange={set('dateMiseService')} type="date" /></FormField>
            <FormField label="Coût horaire (€)"><Input value={form.coutHoraire} onChange={set('coutHoraire')} type="number" /></FormField>
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Annuler</Button>
            <Button disabled={creer.isPending || !form.code || !form.nom || (!form.typeMachineId && !(nouveauType.code && nouveauType.libelle))}
              onClick={enregistrer}>Créer</Button>
          </div>
        </Modal>
      )}
    </>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function RessourcesPage() {
  const { data: s } = useSyntheseRessources();
  const [onglet, setOnglet] = useState<'ateliers' | 'machines'>('ateliers');

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ateliers & machines</h1>
          <p className="page-subtitle">Site → atelier → poste de charge → machine</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="Ateliers" value={s?.ateliers ?? '—'} variant="info" icon="🏭" />
        <KpiCard label="Postes" value={s?.postes ?? '—'} variant="neutral" icon="⚙️" />
        <KpiCard label="Machines" value={s?.machines ?? '—'} variant="accent" icon="🔧" />
        <KpiCard label="Disponibles" value={s?.disponibles ?? '—'} variant="success" icon="✅" />
        <KpiCard label="En panne / maint." value={s ? s.enPanne + s.enMaintenance : '—'} variant={s && s.enPanne > 0 ? 'danger' : 'warning'} icon="⚠" />
      </div>

      {s?.postesSansAtelier > 0 && (
        <div style={{ background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.2)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', color: '#FCD34D', fontSize: '0.85rem' }}>
          {s.postesSansAtelier} poste(s) de charge ne sont rattachés à aucun atelier.
        </div>
      )}

      <div style={{ display: 'flex', gap: '4px', marginBottom: '16px', borderBottom: '1px solid rgba(79,195,247,0.08)', paddingBottom: '10px' }}>
        {(['ateliers', 'machines'] as const).map(t => (
          <button key={t} onClick={() => setOnglet(t)} style={{
            padding: '5px 14px', borderRadius: '6px', border: 'none',
            background: onglet === t ? 'rgba(79,195,247,0.12)' : 'transparent',
            color: onglet === t ? '#4FC3F7' : '#5A7A90',
            cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, fontFamily: 'inherit',
          }}>{t === 'ateliers' ? 'Ateliers' : 'Machines'}</button>
        ))}
      </div>

      {onglet === 'ateliers' ? <OngletAteliers /> : <OngletMachines />}
    </div>
  );
}
