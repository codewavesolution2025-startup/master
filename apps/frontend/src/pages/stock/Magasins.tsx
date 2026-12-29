import { useMemo, useState } from 'react';
import {
  useMagasins, useMagasin, useStockMagasin, useStockNonAffecte, useTransferts,
  useCreateMagasin, useUpdateMagasin, useCreateEmplacementMagasin, useTransferer,
} from '../../hooks/useMagasins';
import { useSites } from '../../hooks/useReferentiels';
import { useAteliers } from '../../hooks/useRessources';
import { Table, Badge, Button, Modal, Select, FormField, Input, KpiCard } from '../../components/ui';

// ═══════════════════════════════════════════════════════════════════════════
// Magasins et sous-magasins — Site → Magasin → Sous-magasin → Emplacement
// ═══════════════════════════════════════════════════════════════════════════

const TYPES = [
  { value: 'MP', label: 'Matières premières' },
  { value: 'PF', label: 'Produits finis' },
  { value: 'EN_COURS', label: 'En-cours' },
  { value: 'BORD_DE_LIGNE', label: 'Bord de ligne' },
  { value: 'QUARANTAINE', label: 'Quarantaine' },
  { value: 'RECEPTION', label: 'Réception' },
  { value: 'EXPEDITION', label: 'Expédition' },
  { value: 'REBUT', label: 'Rebut' },
  { value: 'AUTRE', label: 'Autre' },
];
const TYPE_VARIANT: Record<string, any> = {
  MP: 'info', PF: 'success', EN_COURS: 'accent', BORD_DE_LIGNE: 'accent',
  QUARANTAINE: 'warning', RECEPTION: 'neutral', EXPEDITION: 'neutral', REBUT: 'danger', AUTRE: 'neutral',
};
const libType = (t: string) => TYPES.find(x => x.value === t)?.label || t;
const fmtQ = (v: any) => Number(v || 0).toLocaleString('fr-FR', { maximumFractionDigits: 3 });

const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

type Noeud = any & { enfants: Noeud[]; niveau: number };

function construireArbre(liste: any[]): Noeud[] {
  const parId: Record<string, Noeud> = {};
  liste.forEach(m => { parId[m.id] = { ...m, enfants: [], niveau: 0 }; });
  const racines: Noeud[] = [];
  liste.forEach(m => {
    const n = parId[m.id];
    if (m.parentId && parId[m.parentId]) parId[m.parentId].enfants.push(n); else racines.push(n);
  });
  const aplatir = (noeuds: Noeud[], niveau: number): Noeud[] =>
    noeuds.flatMap(n => [{ ...n, niveau }, ...aplatir(n.enfants, niveau + 1)]);
  return aplatir(racines, 0);
}

// ── Modale de transfert ─────────────────────────────────────────────────────
function ModaleTransfert({ siteId, magasins, preselection, onClose }: {
  siteId: string; magasins: any[]; preselection?: any; onClose: () => void;
}) {
  const transferer = useTransferer();
  const { data: nonAffecte } = useStockNonAffecte(siteId || undefined);
  const { data: stockSource } = useStockMagasin(preselection?.magasinId);
  const [magasinDest, setMagasinDest] = useState('');
  const { data: detailDest } = useMagasin(magasinDest || undefined);

  // Lignes de stock disponibles à la source : stock à ranger ou stock du magasin sélectionné
  const lignes: any[] = preselection?.magasinId ? (stockSource || []) : (nonAffecte || []);
  const [ligneIdx, setLigneIdx] = useState(preselection?.ligneIdx ?? '');
  const [form, setForm] = useState({ quantite: '', emplacementDestId: '', commentaire: '' });
  const ligne = ligneIdx !== '' ? lignes[Number(ligneIdx)] : null;

  const emplacementsDest: any[] = detailDest?.emplacements || [];

  const optionsLignes = lignes.map((l: any, i: number) => ({
    value: String(i),
    label: `${l.reference} — ${l.designation}${l.lot_numero ? ` · lot ${l.lot_numero}` : ''} · ${l.emplacement_code || 'non affecté'} · ${fmtQ(l.quantite)} ${l.unite_mesure || ''}`,
  }));

  const valider = async () => {
    if (!ligne) return alert('Choisir le stock à transférer');
    try {
      await transferer.mutateAsync({
        articleId: ligne.article_id,
        lotId: ligne.lot_id || undefined,
        quantite: Number(form.quantite),
        emplacementSourceId: ligne.emplacement_id || undefined,
        siteSourceId: ligne.emplacement_id ? undefined : ligne.site_id,
        emplacementDestId: form.emplacementDestId,
        commentaire: form.commentaire || undefined,
      });
      onClose();
    } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <Modal title={preselection?.magasinId ? `Transférer depuis ${preselection.magasinNom}` : 'Ranger du stock non affecté'} onClose={onClose} width="640px">
      <FormField label="Stock à transférer" required>
        <Select value={String(ligneIdx)} onChange={v => { setLigneIdx(v); const l = lignes[Number(v)]; setForm(f => ({ ...f, quantite: l ? String(Number(l.quantite)) : '' })); }}
          options={optionsLignes} placeholder={lignes.length ? 'Sélectionner…' : 'Aucun stock disponible'} />
      </FormField>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
        <FormField label="Magasin de destination" required>
          <Select value={magasinDest} onChange={v => { setMagasinDest(v); setForm(f => ({ ...f, emplacementDestId: '' })); }}
            options={magasins.map((m: any) => ({ value: m.id, label: `${'  '.repeat(m.niveau)}${m.nom}` }))} placeholder="Sélectionner…" />
        </FormField>
        <FormField label="Emplacement" required>
          <Select value={form.emplacementDestId} onChange={v => setForm(f => ({ ...f, emplacementDestId: v }))}
            options={emplacementsDest.map((e: any) => ({ value: e.id, label: e.code }))}
            placeholder={!magasinDest ? 'Choisir un magasin' : emplacementsDest.length ? 'Sélectionner…' : 'Aucun emplacement'} />
        </FormField>
        <FormField label="Quantité" required>
          <Input value={form.quantite} onChange={v => setForm(f => ({ ...f, quantite: v }))} type="number" />
        </FormField>
        <FormField label="Commentaire">
          <Input value={form.commentaire} onChange={v => setForm(f => ({ ...f, commentaire: v }))} />
        </FormField>
      </div>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button onClick={valider} disabled={transferer.isPending || !ligne || !form.emplacementDestId || !(Number(form.quantite) > 0)}>Transférer</Button>
      </div>
    </Modal>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function MagasinsPage() {
  const { data: sites } = useSites();
  const [siteId, setSiteId] = useState('');
  const { data: liste, isLoading } = useMagasins(siteId || undefined);
  const { data: ateliers } = useAteliers();
  const { data: nonAffecte } = useStockNonAffecte(siteId || undefined);
  const { data: transferts } = useTransferts(siteId || undefined);

  const arbre = useMemo(() => construireArbre(liste || []), [liste]);
  const [selId, setSelId] = useState<string>('');
  const sel = arbre.find(m => m.id === selId) || null;
  const { data: detail } = useMagasin(sel?.id);
  const { data: stock } = useStockMagasin(sel?.id);

  const creer = useCreateMagasin();
  const modifier = useUpdateMagasin();
  const creerEmp = useCreateEmplacementMagasin();

  const [modaleMag, setModaleMag] = useState<null | { parent?: any }>(null);
  const [formMag, setFormMag] = useState({ code: '', nom: '', siteId: '', type: 'MP', atelierId: '' });
  const [modaleEmp, setModaleEmp] = useState(false);
  const [formEmp, setFormEmp] = useState({ code: '', description: '', capacite: '' });
  const [transfert, setTransfert] = useState<null | any>(null);
  const [onglet, setOnglet] = useState<'stock' | 'emplacements' | 'transferts'>('stock');

  const siteOptions = (sites || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.nom}` }));
  const atelierOptions = (ateliers || []).map((a: any) => ({ value: a.id, label: a.nom }));
  const nbAranger = (nonAffecte || []).length;

  const ouvrirCreation = (parent?: any) => {
    setFormMag({ code: '', nom: '', siteId: parent?.siteId || siteId, type: parent?.type || 'MP', atelierId: '' });
    setModaleMag({ parent });
  };

  const enregistrerMagasin = async () => {
    try {
      const m = await creer.mutateAsync({
        ...formMag, parentId: modaleMag?.parent?.id, atelierId: formMag.atelierId || undefined,
      });
      setModaleMag(null); setSelId(m.id);
    } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Magasins</h1>
          <p className="page-subtitle">Site → magasin → sous-magasin → emplacement</p>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button variant="secondary" onClick={() => setTransfert({})}>⇄ Ranger du stock</Button>
          <Button onClick={() => ouvrirCreation()}>+ Nouveau magasin</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="Magasins" value={arbre.filter(m => !m.parentId).length} variant="info" icon="🏬" />
        <KpiCard label="Sous-magasins" value={arbre.filter(m => m.parentId).length} variant="accent" icon="📦" />
        <KpiCard label="Emplacements" value={arbre.reduce((s, m) => s + m.nbEmplacements, 0)} variant="neutral" icon="📍" />
        <KpiCard label="Articles à ranger" value={nbAranger} variant={nbAranger ? 'warning' : 'success'} icon="⚠" />
      </div>

      <div style={{ marginBottom: '16px' }}>
        <Select value={siteId} onChange={v => { setSiteId(v); setSelId(''); }} options={siteOptions} placeholder="Tous les sites" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', gap: '16px', alignItems: 'start' }}>
        {/* Arborescence */}
        <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(79,195,247,0.08)', borderRadius: '12px', padding: '8px' }}>
          {isLoading && <div style={{ color: '#5A7A90', padding: '10px' }}>Chargement…</div>}
          {!isLoading && arbre.length === 0 && <div style={{ color: '#3A6278', padding: '10px', fontSize: '0.85rem' }}>Aucun magasin</div>}
          {arbre.map(m => (
            <button key={m.id} onClick={() => setSelId(m.id)} style={{
              display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
              padding: `8px 10px 8px ${10 + m.niveau * 18}px`, border: 'none', borderRadius: '8px', cursor: 'pointer',
              background: m.id === selId ? 'rgba(79,195,247,0.12)' : 'transparent', fontFamily: 'inherit', textAlign: 'left',
            }}>
              <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <span style={{ color: m.id === selId ? '#4FC3F7' : '#C4DCF0', fontSize: '0.85rem', fontWeight: m.niveau === 0 ? 600 : 400 }}>
                  {m.niveau > 0 ? '└ ' : ''}{m.nom}
                </span>
                <span style={{ color: '#3A6278', fontSize: '0.72rem' }}>{m.code} · {m.siteCode} · {m.nbEmplacements} empl.</span>
              </span>
              <Badge variant={TYPE_VARIANT[m.type]}>{libType(m.type)}</Badge>
            </button>
          ))}
        </div>

        {/* Détail */}
        <div>
          {!sel ? (
            <div style={{ color: '#3A6278', padding: '20px', fontSize: '0.9rem' }}>
              Sélectionnez un magasin pour voir ses sous-magasins, ses emplacements et son stock.
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap', marginBottom: '14px' }}>
                <div>
                  <div style={{ color: '#E8F4FD', fontSize: '1.05rem', fontWeight: 600 }}>{sel.nom}</div>
                  <div style={{ color: '#5A7A90', fontSize: '0.8rem' }}>
                    {sel.code} · {sel.siteNom} · {libType(sel.type)}{sel.atelierNom ? ` · dessert ${sel.atelierNom}` : ''}
                    {detail?.parent ? ` · sous-magasin de ${detail.parent.nom}` : ''}
                  </div>
                  <div style={{ color: '#3A6278', fontSize: '0.78rem', marginTop: '4px' }}>
                    {sel.nbArticles} article(s) en stock, {fmtQ(sel.quantite)} unités (sous-magasins inclus)
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <Button size="sm" variant="secondary" onClick={() => ouvrirCreation(sel)}>+ Sous-magasin</Button>
                  <Button size="sm" variant="secondary" onClick={() => { setFormEmp({ code: '', description: '', capacite: '' }); setModaleEmp(true); }}>+ Emplacement</Button>
                  <Button size="sm" onClick={() => setTransfert({ magasinId: sel.id, magasinNom: sel.nom })}>⇄ Transférer</Button>
                  {!sel.actif
                    ? <Button size="sm" variant="ghost" onClick={() => modifier.mutateAsync({ id: sel.id, data: { actif: true } })}>Réactiver</Button>
                    : <Button size="sm" variant="ghost" onClick={() => modifier.mutateAsync({ id: sel.id, data: { actif: false } })}>Désactiver</Button>}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '4px', marginBottom: '12px', borderBottom: '1px solid rgba(79,195,247,0.08)', paddingBottom: '10px' }}>
                {(['stock', 'emplacements', 'transferts'] as const).map(t => (
                  <button key={t} onClick={() => setOnglet(t)} style={{
                    padding: '5px 14px', borderRadius: '6px', border: 'none',
                    background: onglet === t ? 'rgba(79,195,247,0.12)' : 'transparent',
                    color: onglet === t ? '#4FC3F7' : '#5A7A90', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600, fontFamily: 'inherit',
                  }}>{t === 'stock' ? 'Stock' : t === 'emplacements' ? 'Emplacements' : 'Transferts du site'}</button>
                ))}
              </div>

              {onglet === 'stock' && (
                <Table data={stock || []} emptyText="Aucun stock dans ce magasin"
                  columns={[
                    { key: 'reference', header: 'Article',
                      render: (r: any) => <div><div style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.8rem' }}>{r.reference}</div>
                        <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{r.designation}</div></div> },
                    { key: 'emplacement', header: 'Emplacement', width: '150px',
                      render: (r: any) => <div><div style={{ color: '#C4DCF0', fontSize: '0.82rem' }}>{r.emplacement_code}</div>
                        {r.magasin_id !== sel.id && <div style={{ color: '#3A6278', fontSize: '0.72rem' }}>{r.magasin_nom}</div>}</div> },
                    { key: 'lot', header: 'Lot', width: '140px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{r.lot_numero || '—'}</span> },
                    { key: 'quantite', header: 'Quantité', width: '120px',
                      render: (r: any) => <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{fmtQ(r.quantite)} <span style={{ color: '#3A6278', fontWeight: 400 }}>{r.unite_mesure}</span></span> },
                  ]}
                />
              )}

              {onglet === 'emplacements' && (
                <Table data={detail?.emplacements || []} emptyText="Aucun emplacement — ajoutez-en un"
                  columns={[
                    { key: 'code', header: 'Code', width: '150px', render: (r: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{r.code}</span> },
                    { key: 'description', header: 'Description', render: (r: any) => <span style={{ color: '#C4DCF0' }}>{r.description || '—'}</span> },
                    { key: 'capacite', header: 'Capacité', width: '100px', render: (r: any) => r.capacite ? fmtQ(r.capacite) : '—' },
                    { key: 'actif', header: 'Statut', width: '90px', render: (r: any) => r.actif ? <Badge variant="success">Actif</Badge> : <Badge variant="neutral">Inactif</Badge> },
                  ]}
                />
              )}

              {onglet === 'transferts' && (
                <Table data={(transferts || []).filter((t: any) => t.site_source === sel.siteCode || t.site_destination === sel.siteCode)} emptyText="Aucun transfert"
                  columns={[
                    { key: 'date', header: 'Date', width: '130px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{new Date(r.date).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span> },
                    { key: 'reference', header: 'Article', render: (r: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.8rem' }}>{r.reference}</span> },
                    { key: 'quantite', header: 'Qté', width: '90px', render: (r: any) => <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{fmtQ(r.quantite)}</span> },
                    { key: 'mouvement', header: 'De → vers', width: '220px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{r.source} → {r.destination}</span> },
                  ]}
                />
              )}
            </>
          )}
        </div>
      </div>

      {modaleMag && (
        <Modal title={modaleMag.parent ? `Nouveau sous-magasin de ${modaleMag.parent.nom}` : 'Nouveau magasin'} onClose={() => setModaleMag(null)} width="580px">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Code" required><Input value={formMag.code} onChange={v => setFormMag(f => ({ ...f, code: v }))} placeholder="MAG-MP-TOLES" /></FormField>
            <FormField label="Type" required><Select value={formMag.type} onChange={v => setFormMag(f => ({ ...f, type: v }))} options={TYPES} /></FormField>
            <div style={{ gridColumn: '1 / -1' }}>
              <FormField label="Nom" required><Input value={formMag.nom} onChange={v => setFormMag(f => ({ ...f, nom: v }))} placeholder="Stock tôles" /></FormField>
            </div>
            {!modaleMag.parent && (
              <div style={{ gridColumn: '1 / -1' }}>
                <FormField label="Site" required><Select value={formMag.siteId} onChange={v => setFormMag(f => ({ ...f, siteId: v }))} options={siteOptions} placeholder="Sélectionner un site" /></FormField>
              </div>
            )}
            {formMag.type === 'BORD_DE_LIGNE' && (
              <div style={{ gridColumn: '1 / -1' }}>
                <FormField label="Atelier desservi"><Select value={formMag.atelierId} onChange={v => setFormMag(f => ({ ...f, atelierId: v }))} options={atelierOptions} placeholder="Aucun" /></FormField>
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setModaleMag(null)}>Annuler</Button>
            <Button onClick={enregistrerMagasin} disabled={creer.isPending || !formMag.code || !formMag.nom || !formMag.siteId}>Créer</Button>
          </div>
        </Modal>
      )}

      {modaleEmp && sel && (
        <Modal title={`Nouvel emplacement dans ${sel.nom}`} onClose={() => setModaleEmp(false)}>
          <FormField label="Code" required><Input value={formEmp.code} onChange={v => setFormEmp(f => ({ ...f, code: v }))} placeholder="A-01-03" /></FormField>
          <FormField label="Description"><Input value={formEmp.description} onChange={v => setFormEmp(f => ({ ...f, description: v }))} placeholder="Allée A, rack 01, niveau 03" /></FormField>
          <FormField label="Capacité"><Input value={formEmp.capacite} onChange={v => setFormEmp(f => ({ ...f, capacite: v }))} type="number" /></FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setModaleEmp(false)}>Annuler</Button>
            <Button disabled={creerEmp.isPending || !formEmp.code} onClick={async () => {
              try {
                await creerEmp.mutateAsync({ magasinId: sel.id, data: { code: formEmp.code, description: formEmp.description || undefined, capacite: formEmp.capacite ? Number(formEmp.capacite) : undefined } });
                setModaleEmp(false); setOnglet('emplacements');
              } catch (e) { alert(messageErreur(e)); }
            }}>Créer</Button>
          </div>
        </Modal>
      )}

      {transfert && (
        <ModaleTransfert siteId={siteId || sel?.siteId || ''} magasins={arbre.filter(m => m.actif)} preselection={transfert.magasinId ? transfert : undefined} onClose={() => setTransfert(null)} />
      )}
    </div>
  );
}
