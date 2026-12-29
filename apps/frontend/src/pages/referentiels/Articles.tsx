import React, { useState } from 'react';
import {
  useArticles, useFamillesArticles,
  useCreateArticle, useUpdateArticle, useDesactiverArticle,
  usePagination, useCouleurs, useActionCouleur, useVariantes, useCreerVariantes,
} from '../../hooks/useReferentiels';
import {
  Table, Badge, Button, Modal, SearchInput,
  Select, FormField, Input, Pagination,
} from '../../components/ui';
import { TYPES_ARTICLE, OPTIONS_TYPES, BadgeType, Pastille, RolesArticle, libelleArticle } from '../../components/ArticleInfos';

const NIVEAUX_CONTROLE = [
  { value: 'REDUIT', label: 'Réduit' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'RENFORCE', label: 'Renforcé' },
  { value: 'RENFORCE_LABO', label: 'Renforcé Labo' },
];

/** Rôles proposés selon le type (modifiables) */
const rolesParDefaut = (type: string) => ({
  vendable: type === 'PF',
  achetable: ['MP', 'EMBALLAGE', 'CONSOMMABLE'].includes(type),
  fabrique: ['PF', 'SF'].includes(type),
});

const emptyForm = {
  reference: '', designation: '', type: 'MP', uniteMesure: 'kg',
  stockMini: 0, stockMaxi: '', delaiReapproJours: 0, prixAchatStd: 0, prixVente: 0, tauxTva: 20,
  gestionParLot: false, niveauControle: 'NORMAL', familleId: '', couleurId: '', poidsUnitaireKg: '',
  ...rolesParDefaut('MP'),
};

const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

export default function ArticlesPage() {
  const [onglet, setOnglet] = useState<'articles' | 'couleurs'>('articles');
  const onglets = (
    <div style={{ display: 'flex', gap: '4px', flex: 1 }}>
      {([['articles', 'Articles'], ['couleurs', '🎨 Couleurs']] as const).map(([k, l]) => (
        <button key={k} onClick={() => setOnglet(k)} style={{
          background: onglet === k ? 'rgba(79,195,247,0.12)' : 'none', border: `1px solid ${onglet === k ? 'rgba(79,195,247,0.35)' : 'transparent'}`,
          borderRadius: 8, cursor: 'pointer', padding: '6px 12px', fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 600,
          color: onglet === k ? '#4FC3F7' : '#5A7A90',
        }}>{l}</button>
      ))}
    </div>
  );
  return (
    <div className="page">
      {onglet === 'articles' ? <ListeArticles onglets={onglets} /> : <Couleurs onglets={onglets} />}
    </div>
  );
}

function ListeArticles({ onglets }: { onglets: React.ReactNode }) {
  const { page, setPage } = usePagination();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [role, setRole] = useState('');
  const [couleurFilter, setCouleurFilter] = useState('');
  const [actifFilter, setActifFilter] = useState('true');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<any>(emptyForm);
  const [variantesDe, setVariantesDe] = useState<any | null>(null);

  const { data, isLoading } = useArticles({
    search: search || undefined,
    type: typeFilter || undefined,
    actif: actifFilter || undefined,
    couleurId: couleurFilter || undefined,
    ...(role ? { [role]: 'true' } : {}),
    page, limit: 20,
  });
  const { data: compteurs } = useArticles({ actif: 'true', limit: 500 });

  const { data: familles } = useFamillesArticles();
  const { data: couleurs } = useCouleurs();
  const createArticle = useCreateArticle();
  const updateArticle = useUpdateArticle(editingId || '');
  const desactiver = useDesactiverArticle();

  const articles = data?.data || [];
  const total = data?.total || 0;
  const pages = data?.pages || 1;
  const tous: any[] = compteurs?.data || [];
  const nbType = (t: string) => tous.filter(a => a.type === t).length;

  const openCreate = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowModal(true);
  };

  const openEdit = (article: any) => {
    setForm({
      reference: article.reference,
      designation: article.designation,
      type: article.type,
      uniteMesure: article.uniteMesure,
      stockMini: article.stockMini,
      stockMaxi: article.stockMaxi || '',
      delaiReapproJours: article.delaiReapproJours,
      prixAchatStd: article.prixAchatStd,
      prixVente: article.prixVente ?? 0,
      tauxTva: Number(article.tauxTva ?? 20),
      gestionParLot: article.gestionParLot,
      niveauControle: article.niveauControle,
      familleId: article.familleId || '',
      couleurId: article.couleurId || '',
      poidsUnitaireKg: article.poidsUnitaireKg ?? '',
      vendable: !!article.vendable, achetable: !!article.achetable, fabrique: !!article.fabrique,
      modele: article.modele, nbVariantes: article.nbVariantes,
    });
    setEditingId(article.id);
    setShowModal(true);
  };

  const handleSubmit = async () => {
    try {
      const { modele, nbVariantes, ...reste } = form;
      const payload = {
        ...reste,
        stockMini: Number(form.stockMini),
        stockMaxi: form.stockMaxi ? Number(form.stockMaxi) : undefined,
        delaiReapproJours: Number(form.delaiReapproJours),
        prixAchatStd: Number(form.prixAchatStd),
        prixVente: Number(form.prixVente || 0),
        tauxTva: Number(form.tauxTva ?? 20),
        familleId: form.familleId || undefined,
        couleurId: form.couleurId || null,
        poidsUnitaireKg: form.poidsUnitaireKg !== '' ? Number(form.poidsUnitaireKg) : undefined,
      };
      if (editingId) {
        await updateArticle.mutateAsync(payload);
      } else {
        await createArticle.mutateAsync(payload);
      }
      setShowModal(false);
    } catch (e: any) {
      alert(messageErreur(e));
    }
  };

  const handleDesactiver = async (id: string, ref: string) => {
    if (!confirm(`Désactiver l'article ${ref} ?`)) return;
    await desactiver.mutateAsync(id);
  };

  const set = (k: string) => (v: string) => setForm((f: any) => ({ ...f, [k]: v }));
  const coche = (k: string, label: string, aide: string) => (
    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', cursor: 'pointer' }}>
      <input type="checkbox" checked={!!form[k]} onChange={e => setForm((f: any) => ({ ...f, [k]: e.target.checked }))} style={{ marginTop: 3 }} />
      <span><span style={{ color: '#C4DCF0', fontSize: '0.875rem', fontWeight: 600 }}>{label}</span><br /><span style={{ color: '#5A7A90', fontSize: '0.75rem' }}>{aide}</span></span>
    </label>
  );

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Articles</h1>
          <p className="page-subtitle">{total} articles · Référentiel central</p>
        </div>
        {onglets}
        <Button onClick={openCreate}>+ Nouvel article</Button>
      </div>

      {/* Répartition par type : produit fini / semi-fini / matières… */}
      <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
        {[{ value: '', label: 'Tous', n: tous.length }, ...Object.entries(TYPES_ARTICLE).map(([value, t]) => ({ value, label: t.label, n: nbType(value), aide: t.aide }))].map((t: any) => (
          <button key={t.value || 'tous'} title={t.aide} onClick={() => { setTypeFilter(t.value); setPage(1); }} style={{
            padding: '6px 12px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: 600,
            border: `1px solid ${typeFilter === t.value ? '#4FC3F7' : 'rgba(79,195,247,0.12)'}`,
            background: typeFilter === t.value ? 'rgba(79,195,247,0.12)' : 'rgba(255,255,255,0.02)', color: typeFilter === t.value ? '#4FC3F7' : '#94A3B8',
          }}>{t.label} <span style={{ opacity: 0.7 }}>{t.n}</span></button>
        ))}
      </div>

      {/* Filtres */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <SearchInput value={search} onChange={v => { setSearch(v); setPage(1); }} placeholder="Référence, désignation, couleur..." />
        <Select value={role} onChange={v => { setRole(v); setPage(1); }} placeholder="Tous les rôles"
          options={[{ value: 'vendable', label: 'Vendus' }, { value: 'fabrique', label: 'Fabriqués' }, { value: 'achetable', label: 'Achetés' }]} />
        <Select value={couleurFilter} onChange={v => { setCouleurFilter(v); setPage(1); }} placeholder="Toutes les couleurs"
          options={(couleurs || []).map((c: any) => ({ value: c.id, label: c.libelle }))} />
        <Select value={actifFilter} onChange={v => { setActifFilter(v); setPage(1); }}
          options={[{ value: 'true', label: 'Actifs' }, { value: 'false', label: 'Inactifs' }]}
          placeholder="Tous" />
      </div>

      {/* Tableau */}
      <Table<any>
        loading={isLoading}
        data={articles}
        emptyText="Aucun article trouvé"
        columns={[
          { key: 'reference', header: 'Référence', width: '170px',
            render: r => (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Pastille couleur={r.couleur} />
                <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{r.reference}</span>
              </span>) },
          { key: 'designation', header: 'Désignation', render: r => (
            <div>
              <div style={{ color: '#C4DCF0' }}>{r.designation}</div>
              {r.modele && <div style={{ color: '#5A7A90', fontSize: '0.75rem' }}>Variante de {r.modele.reference}</div>}
              {r.nbVariantes > 0 && <div style={{ color: '#A78BFA', fontSize: '0.75rem' }}>Modèle — {r.nbVariantes} couleur{r.nbVariantes > 1 ? 's' : ''}</div>}
            </div>) },
          { key: 'type', header: 'Type', width: '130px', render: r => <BadgeType type={r.type} /> },
          { key: 'roles', header: 'Rôle', width: '170px', render: r => <RolesArticle a={r} /> },
          { key: 'uniteMesure', header: 'Unité', width: '60px',
            render: r => <span style={{ color: '#5A7A90' }}>{r.uniteMesure}</span> },
          { key: 'prix', header: 'Prix', width: '110px',
            render: r => <span style={{ color: '#C4DCF0', fontSize: '0.82rem' }}>{r.vendable && Number(r.prixVente) ? `${Number(r.prixVente).toFixed(2)} € HT` : r.prixAchatStd ? `${Number(r.prixAchatStd).toFixed(2)} € achat` : '—'}</span> },
          { key: 'actif', header: 'Statut', width: '80px',
            render: r => r.actif ? <Badge variant="success">Actif</Badge> : <Badge variant="neutral">Inactif</Badge> },
          { key: 'actions', header: '', width: '220px',
            render: r => (
              <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                {!r.modeleId && ['PF', 'SF'].includes(r.type) && (
                  <Button size="sm" variant="ghost" onClick={() => setVariantesDe(r)}>🎨 Couleurs</Button>
                )}
                <Button size="sm" variant="secondary" onClick={() => openEdit(r)}>Modifier</Button>
                {r.actif && (
                  <Button size="sm" variant="danger" onClick={() => handleDesactiver(r.id, r.reference)}>
                    Désact.
                  </Button>
                )}
              </div>
            )},
        ]}
      />

      <Pagination page={page} pages={pages} total={total} onPage={setPage} />

      {/* Modal création/édition */}
      {showModal && (
        <Modal
          title={editingId ? `Modifier ${form.reference}` : 'Nouvel article'}
          onClose={() => setShowModal(false)}
          width="700px"
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Référence" required>
              <Input value={form.reference} onChange={set('reference')} placeholder="MP-ACIER-001" required />
            </FormField>
            <FormField label="Type" required>
              <Select value={form.type} onChange={v => setForm((f: any) => ({ ...f, type: v, ...(editingId ? {} : rolesParDefaut(v)) }))} options={OPTIONS_TYPES} />
            </FormField>
          </div>
          <div style={{ color: '#5A7A90', fontSize: '0.78rem', margin: '-6px 0 10px' }}>{TYPES_ARTICLE[form.type]?.aide}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Désignation" required>
              <Input value={form.designation} onChange={set('designation')} placeholder="Acier inoxydable 304" />
            </FormField>
            <FormField label="Unité de mesure" required>
              <Input value={form.uniteMesure} onChange={set('uniteMesure')} placeholder="kg, m, L, u..." />
            </FormField>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(79,195,247,0.1)', borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
            <div style={{ color: '#94A3B8', fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>Rôle de l'article</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              {coche('vendable', 'Vendable', 'Devis, commandes, factures')}
              {coche('fabrique', 'Fabriqué', 'Nomenclature et ordres de fabrication')}
              {coche('achetable', 'Achetable', 'Demandes et commandes d\'achat')}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Couleur">
              <Select value={form.couleurId} onChange={set('couleurId')} placeholder="Sans couleur"
                options={(couleurs || []).filter((c: any) => c.actif || c.id === form.couleurId).map((c: any) => ({ value: c.id, label: `${c.libelle}${c.codeRal ? ` (${c.codeRal})` : ''}` }))} />
            </FormField>
            <FormField label="Poids unitaire (kg)">
              <Input value={form.poidsUnitaireKg} onChange={set('poidsUnitaireKg')} type="number" placeholder="optionnel" />
            </FormField>
            <FormField label="Famille">
              <Select value={form.familleId} onChange={set('familleId')}
                options={(familles || []).map((f: any) => ({ value: f.id, label: f.nom }))}
                placeholder="Sans famille" />
            </FormField>
            <FormField label="Niveau contrôle">
              <Select value={form.niveauControle} onChange={set('niveauControle')} options={NIVEAUX_CONTROLE} />
            </FormField>
            <FormField label="Stock mini">
              <Input value={form.stockMini} onChange={set('stockMini')} type="number" placeholder="0" />
            </FormField>
            <FormField label="Stock maxi">
              <Input value={form.stockMaxi} onChange={set('stockMaxi')} type="number" placeholder="optionnel" />
            </FormField>
            <FormField label="Délai réappro (jours)">
              <Input value={form.delaiReapproJours} onChange={set('delaiReapproJours')} type="number" placeholder="7" />
            </FormField>
            <FormField label="Prix achat std (€)">
              <Input value={form.prixAchatStd} onChange={set('prixAchatStd')} type="number" placeholder="0.00" />
            </FormField>
            <FormField label="Prix de vente HT (€)">
              <Input value={form.prixVente} onChange={set('prixVente')} type="number" placeholder="0.00" />
            </FormField>
            <FormField label="TVA (%)">
              <Select value={String(Number(form.tauxTva))} onChange={set('tauxTva')} options={[
                { value: '20', label: '20 %' }, { value: '10', label: '10 %' }, { value: '5.5', label: '5,5 %' },
                { value: '2.1', label: '2,1 %' }, { value: '0', label: '0 %' },
              ]} />
            </FormField>
          </div>

          <FormField label="Gestion par lot">
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input type="checkbox" checked={form.gestionParLot}
                onChange={e => setForm((f: any) => ({ ...f, gestionParLot: e.target.checked }))} />
              <span style={{ color: '#C4DCF0', fontSize: '0.875rem' }}>Activer la traçabilité par lot (FIFO/FEFO)</span>
            </label>
          </FormField>
          {form.modele && <p style={{ color: '#5A7A90', fontSize: '0.8rem' }}>Variante du modèle {form.modele.reference} : elle utilise la nomenclature du modèle (colorant selon sa couleur) sauf si elle a la sienne.</p>}

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '8px' }}>
            <Button variant="ghost" onClick={() => setShowModal(false)}>Annuler</Button>
            <Button
              onClick={handleSubmit}
              disabled={createArticle.isPending || updateArticle.isPending}
            >
              {editingId ? 'Enregistrer' : 'Créer l\'article'}
            </Button>
          </div>
        </Modal>
      )}

      {variantesDe && <Variantes modele={variantesDe} onClose={() => setVariantesDe(null)} />}
    </>
  );
}

/** Variantes de couleur d'un modèle : liste et création en un clic par couleur */
function Variantes({ modele, onClose }: { modele: any; onClose: () => void }) {
  const { data: variantes } = useVariantes(modele.id);
  const { data: couleurs } = useCouleurs();
  const creer = useCreerVariantes(modele.id);
  const [choix, setChoix] = useState<string[]>([]);
  const existantes = new Set((variantes || []).map((v: any) => v.couleurId));
  const dispo = (couleurs || []).filter((c: any) => c.actif && !existantes.has(c.id));

  return (
    <Modal title={`Couleurs de ${modele.reference}`} onClose={onClose} width="720px">
      <p style={{ color: '#94A3B8', fontSize: '0.85rem', marginTop: 0 }}>
        Chaque couleur devient un article (variante) : c'est lui qu'on vend et qu'on fabrique.
        La nomenclature et la gamme de <b>{modele.reference}</b> servent à toutes les couleurs ; le colorant
        (mélange-maître de la couleur) est ajouté automatiquement à l'OF sur les lignes « matière à colorer ».
      </p>
      <Table data={variantes || []} emptyText="Aucune variante : choisissez les couleurs ci-dessous"
        columns={[
          { key: 'c', header: 'Couleur', width: '170px', render: (v: any) => <Pastille couleur={v.couleur} libelle /> },
          { key: 'r', header: 'Référence', render: (v: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{v.reference}</span> },
          { key: 'd', header: 'Désignation', render: (v: any) => <span style={{ color: '#C4DCF0' }}>{v.designation}</span> },
          { key: 's', header: '', width: '80px', render: (v: any) => v.actif ? <Badge variant="success">Actif</Badge> : <Badge variant="neutral">Inactif</Badge> },
        ]} />
      <div style={{ marginTop: 14, color: '#94A3B8', fontSize: '0.8rem', fontWeight: 700 }}>Ajouter des couleurs</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, margin: '8px 0 12px' }}>
        {dispo.map((c: any) => {
          const on = choix.includes(c.id);
          return (
            <button key={c.id} onClick={() => setChoix(x => on ? x.filter(i => i !== c.id) : [...x, c.id])} style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 16, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.8rem',
              border: `1px solid ${on ? '#4FC3F7' : 'rgba(79,195,247,0.15)'}`, background: on ? 'rgba(79,195,247,0.14)' : 'transparent', color: '#C4DCF0',
            }}><Pastille couleur={c} /> {c.libelle}{!c.masterbatchId && <span title="Pas de mélange-maître défini" style={{ color: '#FCD34D' }}>⚠</span>}</button>
          );
        })}
        {!dispo.length && <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>Toutes les couleurs actives existent déjà.</span>}
      </div>
      {choix.length > 0 && <p style={{ color: '#5A7A90', fontSize: '0.78rem' }}>Références créées : {choix.map(id => `${modele.reference}-${(couleurs || []).find((c: any) => c.id === id)?.code}`).join(', ')}</p>}
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Fermer</Button>
        <Button disabled={!choix.length || creer.isPending} onClick={async () => {
          try { await creer.mutateAsync(choix); setChoix([]); } catch (e) { alert(messageErreur(e)); }
        }}>Créer {choix.length || ''} variante{choix.length > 1 ? 's' : ''}</Button>
      </div>
    </Modal>
  );
}

/** Référentiel des couleurs : teinte, RAL, clarté (ordre de passage), mélange-maître et dosage */
function Couleurs({ onglets }: { onglets: React.ReactNode }) {
  const { data, isLoading } = useCouleurs();
  const action = useActionCouleur();
  const [f, setF] = useState<any | null>(null);
  const { data: mps } = useArticles({ achetable: 'true', actif: 'true', limit: 200 });
  const set = (k: string) => (v: string) => setF((x: any) => ({ ...x, [k]: v }));

  const enregistrer = async () => {
    try {
      await action.mutateAsync({
        id: f.id, data: {
          code: String(f.code).toUpperCase(), libelle: f.libelle, codeRal: f.codeRal || null, hex: f.hex, clarte: Number(f.clarte),
          masterbatchId: f.masterbatchId || null, dosagePct: Number(f.dosagePct || 0), actif: f.actif !== false,
        },
      });
      setF(null);
    } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">Couleurs</h1>
          <p className="page-subtitle">Plasturgie : teintes des produits, colorant (mélange-maître) et ordre de passage sur les presses (clair → foncé)</p>
        </div>
        {onglets}
        <Button onClick={() => setF({ code: '', libelle: '', codeRal: '', hex: '#888888', clarte: '5', masterbatchId: '', dosagePct: '2', actif: true })}>+ Nouvelle couleur</Button>
      </div>
      <Table loading={isLoading} data={data || []} emptyText="Aucune couleur" onRowClick={(c: any) => setF({ ...c, clarte: String(c.clarte), dosagePct: String(Number(c.dosagePct)), masterbatchId: c.masterbatchId || '', codeRal: c.codeRal || '' })}
        columns={[
          { key: 'c', header: 'Couleur', width: '190px', render: (c: any) => <Pastille couleur={c} libelle taille={16} /> },
          { key: 'code', header: 'Code', width: '100px', render: (c: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{c.code}</span> },
          { key: 'ral', header: 'RAL', width: '100px', render: (c: any) => <span style={{ color: '#94A3B8' }}>{c.codeRal || '—'}</span> },
          { key: 'clarte', header: 'Clarté', width: '150px', render: (c: any) => (
            <span title="1 = naturel / très clair … 9 = noir" style={{ display: 'inline-flex', gap: 2 }}>
              {Array.from({ length: 9 }, (_, i) => <span key={i} style={{ width: 9, height: 9, borderRadius: 2, background: i < c.clarte ? `hsl(210, 10%, ${88 - i * 9}%)` : 'rgba(255,255,255,0.05)' }} />)}
              <span style={{ color: '#5A7A90', fontSize: '0.75rem', marginLeft: 6 }}>{c.clarte}</span>
            </span>) },
          { key: 'mb', header: 'Mélange-maître', render: (c: any) => c.masterbatchReference
            ? <span style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{c.masterbatchReference} <span style={{ color: '#5A7A90' }}>· {Number(c.dosagePct)} %</span></span>
            : <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{c.code === 'NAT' ? 'Aucun (matière naturelle)' : 'Non défini'}</span> },
          { key: 'n', header: 'Articles', width: '80px', render: (c: any) => <span style={{ color: '#94A3B8' }}>{c.nbArticles}</span> },
          { key: 'a', header: '', width: '80px', render: (c: any) => c.actif ? <Badge variant="success">Active</Badge> : <Badge variant="neutral">Inactive</Badge> },
        ]} />
      <p style={{ color: '#5A7A90', fontSize: '0.8rem' }}>
        Le mélange-maître est ajouté aux OF des articles de cette couleur : quantité = matière « à colorer » de la nomenclature × dosage.
        La clarté ordonne les changements de couleur sur une presse : passer du clair au foncé demande peu de purge, l'inverse beaucoup plus.
      </p>

      {f && (
        <Modal title={f.id ? `Couleur ${f.libelle}` : 'Nouvelle couleur'} onClose={() => setF(null)} width="600px">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0 14px' }}>
            <FormField label="Code" required><Input value={f.code} onChange={set('code')} placeholder="ROUGE" /></FormField>
            <FormField label="Libellé" required><Input value={f.libelle} onChange={set('libelle')} placeholder="Rouge" /></FormField>
            <FormField label="Code RAL"><Input value={f.codeRal} onChange={set('codeRal')} placeholder="RAL 3020" /></FormField>
            <FormField label="Teinte">
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="color" value={f.hex} onChange={e => set('hex')(e.target.value.toUpperCase())} style={{ width: 44, height: 34, background: 'none', border: 'none', cursor: 'pointer' }} />
                <Input value={f.hex} onChange={set('hex')} />
              </div>
            </FormField>
            <FormField label="Clarté (1 clair → 9 noir)">
              <Select value={String(f.clarte)} onChange={set('clarte')} options={Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}${i === 0 ? ' — naturel / très clair' : i === 8 ? ' — noir' : ''}` }))} />
            </FormField>
            <FormField label="Dosage (%)"><Input value={f.dosagePct} onChange={set('dosagePct')} type="number" /></FormField>
          </div>
          <FormField label="Mélange-maître (colorant)">
            <Select value={f.masterbatchId} onChange={set('masterbatchId')} placeholder="Aucun (matière naturelle)"
              options={(mps?.data || []).map((a: any) => ({ value: a.id, label: libelleArticle(a) }))} />
          </FormField>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#C4DCF0', fontSize: '0.85rem', marginBottom: 12 }}>
            <input type="checkbox" checked={f.actif !== false} onChange={e => setF((x: any) => ({ ...x, actif: e.target.checked }))} /> Active
          </label>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            {f.id && <div style={{ marginRight: 'auto' }}><Button variant="danger" onClick={async () => {
              if (!confirm(`Supprimer la couleur ${f.libelle} ?`)) return;
              try { await action.mutateAsync({ id: f.id, supprimer: true }); setF(null); } catch (e) { alert(messageErreur(e)); }
            }}>Supprimer</Button></div>}
            <Button variant="ghost" onClick={() => setF(null)}>Annuler</Button>
            <Button disabled={!f.code || !f.libelle || action.isPending} onClick={enregistrer}>Enregistrer</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
