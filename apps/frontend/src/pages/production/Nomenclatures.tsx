import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  useNomenclaturesMrp, useNomenclatureMrp, useApercuNomenclature, useCasEmploi, useActionMrp, messageErreur, api,
} from '../../hooks/useMrp';
import { useGammes } from '../../hooks/useProduction';
import { useArticles, useSites } from '../../hooks/useReferentiels';
import { Table, Badge, Button, Modal, Select, FormField, Input, SearchInput } from '../../components/ui';
import { fmtEur, fmtQte, styles, Champ } from '../ventes/commun';
import { BadgeType, libelleArticle } from '../../components/ArticleInfos';

// ═══════════════════════════════════════════════════════════════════════════
// Nomenclatures (inspiré d'Odoo) : plusieurs nomenclatures par article,
// séquence (priorité), type, gamme, composants, sous-produits, structure & coûts
// ═══════════════════════════════════════════════════════════════════════════

export const TYPES_NOM: Record<string, { label: string; variant: any; aide: string }> = {
  FABRICATION: { label: 'Fabrication', variant: 'info', aide: 'Fabriquer ce produit (ordre de fabrication)' },
  KIT: { label: 'Kit', variant: 'accent', aide: 'Éclaté en ses composants dans les nomenclatures et OF qui l\'utilisent' },
  SOUS_TRAITANCE: { label: 'Sous-traitance', variant: 'warning', aide: 'Fabriqué par un sous-traitant' },
};
const STATUT_NOM: Record<string, { label: string; variant: any }> = {
  BROUILLON: { label: 'Brouillon', variant: 'neutral' }, VALIDEE: { label: 'Active', variant: 'success' }, OBSOLETE: { label: 'Archivée', variant: 'danger' },
};
const CONSOMMATION: Record<string, string> = {
  FLEXIBLE: 'Flexible — tout écart accepté',
  AVERTISSEMENT: 'Avertissement — écart à confirmer',
  STRICT: 'Stricte — aucun écart autorisé',
};

/** Sélecteur d'article avec filtre texte (évite les listes de 200 lignes) */
export function ChoixArticle({ value, onChange, types, placeholder, exclure, filtres }: {
  value: string; onChange: (v: string) => void; types?: string; placeholder?: string; exclure?: string;
  /** Filtres supplémentaires de la liste (fabrique, vendable, exclureModeles…) */
  filtres?: Record<string, string>;
}) {
  const [recherche, setRecherche] = useState('');
  const { data } = useArticles({ limit: 100, actif: 'true', search: recherche || undefined, type: types, ...(filtres || {}) });
  const options = (data?.data || []).filter((a: any) => a.id !== exclure).map((a: any) => ({ value: a.id, label: libelleArticle(a) }));
  return (
    <div style={{ display: 'grid', gap: '4px' }}>
      <Input value={recherche} onChange={setRecherche} placeholder="Filtrer : référence, désignation…" />
      <Select value={value} onChange={onChange} options={options} placeholder={placeholder || 'Choisir…'} />
    </div>
  );
}

export default function NomenclaturesPage() {
  const [sp, setSp] = useSearchParams();
  const [recherche, setRecherche] = useState('');
  const [type, setType] = useState('');
  const [statut, setStatut] = useState('');
  const { data, isLoading } = useNomenclaturesMrp({ recherche, type, statut });
  const [ouvert, setOuvert] = useState<string | null>(sp.get('id'));
  const [nouveau, setNouveau] = useState(false);
  useEffect(() => { setOuvert(sp.get('id')); }, [sp]);
  const ouvrir = (id: string | null) => { setOuvert(id); setSp(id ? { id } : {}); };

  const liste: any[] = data || [];
  const parArticle: Record<string, number> = liste.reduce((m: Record<string, number>, n) => ({ ...m, [n.article_id]: (m[n.article_id] || 0) + 1 }), {} as Record<string, number>);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Nomenclatures</h1>
          <p className="page-subtitle">Un article peut avoir plusieurs nomenclatures — la séquence la plus basse est proposée sur les OF</p>
        </div>
        <Button onClick={() => setNouveau(true)}>+ Nouvelle nomenclature</Button>
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 280px' }}><SearchInput value={recherche} onChange={setRecherche} placeholder="Article, référence, libellé…" /></div>
        <Select value={type} onChange={setType} placeholder="Tous les types" options={Object.entries(TYPES_NOM).map(([value, t]) => ({ value, label: t.label }))} />
        <Select value={statut} onChange={setStatut} placeholder="Actives et brouillons" options={Object.entries(STATUT_NOM).map(([value, s]) => ({ value, label: s.label }))} />
      </div>

      <Table loading={isLoading} data={liste} emptyText="Aucune nomenclature" onRowClick={(r: any) => ouvrir(r.id)}
        columns={[
          { key: 'article', header: 'Produit', render: (r: any) => (
            <div>
              <div style={styles.ref}>{r.article_reference} <BadgeType type={r.article_type} court /></div>
              <div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{r.article_designation}</div>
            </div>) },
          { key: 'libelle', header: 'Nomenclature', render: (r: any) => (
            <div>
              <div style={{ color: '#C4DCF0' }}>{r.libelle || `Version ${r.version}`}{r.reference && <span style={styles.sous}> · {r.reference}</span>}</div>
              <div style={styles.sous}>v{r.version}{parArticle[r.article_id] > 1 && ` · ${parArticle[r.article_id]} nomenclatures pour ce produit`}</div>
            </div>) },
          { key: 'seq', header: 'Séq.', width: '60px', render: (r: any) => <span style={{ color: '#5A7A90' }}>{r.sequence}</span> },
          { key: 'type', header: 'Type', width: '120px', render: (r: any) => <Badge variant={TYPES_NOM[r.type]?.variant}>{TYPES_NOM[r.type]?.label}</Badge> },
          { key: 'qte', header: 'Qté', width: '80px', render: (r: any) => <span style={{ color: '#5A7A90' }}>{fmtQte(r.quantite_base)} {r.unite_mesure}</span> },
          { key: 'comp', header: 'Composants', width: '100px', render: (r: any) => <span style={{ color: '#5A7A90' }}>{r.nb_composants}</span> },
          { key: 'gamme', header: 'Gamme', width: '130px', render: (r: any) => <span style={{ color: '#5A7A90', fontFamily: 'monospace', fontSize: '0.8rem' }}>{r.gamme_code || '—'}</span> },
          { key: 'statut', header: 'Statut', width: '150px', render: (r: any) => (
            <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
              <Badge variant={STATUT_NOM[r.statut]?.variant}>{STATUT_NOM[r.statut]?.label}</Badge>
              {r.par_defaut && <Badge variant="accent">Par défaut</Badge>}
            </div>) },
        ]}
      />

      {nouveau && <NouvelleNomenclature onClose={() => setNouveau(false)} onCree={id => { setNouveau(false); ouvrir(id); }} />}
      {ouvert && <DetailNomenclature id={ouvert} onClose={() => ouvrir(null)} onOuvrir={ouvrir} />}
    </div>
  );
}

function NouvelleNomenclature({ onClose, onCree }: { onClose: () => void; onCree: (id: string) => void }) {
  const [f, setF] = useState({ articleId: '', libelle: '', reference: '', quantiteBase: '1', type: 'FABRICATION', sequence: '10', gammeId: '', consommation: 'AVERTISSEMENT' });
  const { data: gammes } = useGammes(f.articleId || undefined);
  const creer = useActionMrp((d: any) => api.post('/mrp/nomenclatures', d).then(r => r.data));
  const set = (k: string) => (v: string) => setF(x => ({ ...x, [k]: v }));
  return (
    <Modal title="Nouvelle nomenclature" onClose={onClose} width="620px">
      <FormField label="Produit fabriqué (produit fini, semi-fini ou modèle de couleurs)" required><ChoixArticle value={f.articleId} onChange={set('articleId')} filtres={{ fabrique: 'true' }} /></FormField>
      <div style={styles.grille('2fr 1fr')}>
        <FormField label="Libellé"><Input value={f.libelle} onChange={set('libelle')} placeholder="Ex. : fabrication standard, variante acier…" /></FormField>
        <FormField label="Référence"><Input value={f.reference} onChange={set('reference')} placeholder="Facultatif" /></FormField>
        <FormField label="Type"><Select value={f.type} onChange={set('type')} options={Object.entries(TYPES_NOM).map(([value, t]) => ({ value, label: t.label }))} /></FormField>
        <FormField label="Quantité produite"><Input value={f.quantiteBase} onChange={set('quantiteBase')} type="number" /></FormField>
        <FormField label="Gamme">
          <Select value={f.gammeId} onChange={set('gammeId')} placeholder={f.articleId ? 'Sans gamme' : 'Choisir d\'abord le produit'}
            options={(Array.isArray(gammes) ? gammes : []).filter((g: any) => g.statut !== 'OBSOLETE').map((g: any) => ({ value: g.id, label: `${g.code} v${g.version}` }))} />
        </FormField>
        <FormField label="Séquence (priorité)"><Input value={f.sequence} onChange={set('sequence')} type="number" /></FormField>
      </div>
      <FormField label="Consommation des composants"><Select value={f.consommation} onChange={set('consommation')} options={Object.entries(CONSOMMATION).map(([value, label]) => ({ value, label }))} /></FormField>
      <p style={styles.sous}>{TYPES_NOM[f.type].aide}. La nomenclature est créée en brouillon : ajoutez les composants puis activez-la.</p>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button disabled={!f.articleId || !(Number(f.quantiteBase) > 0) || creer.isPending} onClick={async () => {
          try {
            const n = await creer.mutateAsync({
              articleId: f.articleId, libelle: f.libelle || undefined, reference: f.reference || undefined, type: f.type,
              quantiteBase: Number(f.quantiteBase), sequence: Number(f.sequence) || 10, gammeId: f.gammeId || undefined, consommation: f.consommation,
            });
            onCree(n.id);
          } catch (e) { alert(messageErreur(e)); }
        }}>Créer</Button>
      </div>
    </Modal>
  );
}

type Onglet = 'composants' | 'operations' | 'sous-produits' | 'apercu' | 'liens';

function DetailNomenclature({ id, onClose, onOuvrir }: { id: string; onClose: () => void; onOuvrir: (id: string) => void }) {
  const navigate = useNavigate();
  const { data: n, isLoading } = useNomenclatureMrp(id);
  const action = useActionMrp((fn: () => Promise<any>) => fn());
  const [onglet, setOnglet] = useState<Onglet>('composants');
  const [parametres, setParametres] = useState(false);
  const [ligne, setLigne] = useState({ composantId: '', quantite: '1', tauxPertePct: '0', operationId: '', aColorer: false });
  const [sousProduit, setSousProduit] = useState({ articleId: '', quantite: '1', partCoutPct: '0' });

  if (isLoading || !n) return <Modal title="Nomenclature" onClose={onClose} width="1080px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const modifiable = n.statut !== 'OBSOLETE';
  const operations: any[] = n.gamme?.operations || [];
  const opOptions = operations.map(o => ({ value: o.id, label: `${o.numeroOp} — ${o.libelle}` }));
  const executer = async (fn: () => Promise<any>, apres?: (r: any) => void) => {
    try { const r = await action.mutateAsync(fn); apres?.(r); } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <Modal title={`${n.article?.reference} — ${n.libelle || `Nomenclature v${n.version}`}`} onClose={onClose} width="1080px">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={styles.grille('repeat(6, minmax(100px, auto))')}>
          <Champ label="Produit">{n.article?.designation}</Champ>
          <Champ label="Quantité">{fmtQte(n.quantiteBase)} {n.article?.uniteMesure}</Champ>
          <Champ label="Type"><Badge variant={TYPES_NOM[n.type]?.variant}>{TYPES_NOM[n.type]?.label}</Badge></Champ>
          <Champ label="Séquence">{n.sequence}{n.parDefaut && <Badge variant="accent" style={{ marginLeft: 6 }}>Par défaut</Badge>}</Champ>
          <Champ label="Gamme">{n.gamme ? <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => navigate('/production/gammes')}>{n.gamme.code} v{n.gamme.version}</span> : '—'}</Champ>
          <Champ label="Statut"><Badge variant={STATUT_NOM[n.statut]?.variant}>{STATUT_NOM[n.statut]?.label}</Badge></Champ>
        </div>
        {modifiable && <Button size="sm" variant="secondary" onClick={() => setParametres(true)}>⚙ Paramètres</Button>}
      </div>
      <div style={{ ...styles.sous, marginTop: '8px' }}>
        Consommation : {CONSOMMATION[n.consommation]} · Production possible : {n.disponibiliteRequise === 'TOUS' ? 'quand tous les composants sont disponibles' : 'dès que ceux de la 1re opération le sont'}
        {n.delaiJours > 0 && ` · Délai de fabrication : ${n.delaiJours} j`}
        {n.nbOf > 0 && ` · Utilisée par ${n.nbOf} OF (${n.nbOfActifs} en cours)`}
      </div>
      {n.lignes.some((l: any) => l.aColorer) && (
        <div style={{ ...styles.info, marginTop: '8px', borderColor: 'rgba(244,114,182,0.3)' }}>
          🎨 Nomenclature commune à toutes les couleurs de {n.article?.reference} : sur l'OF d'une variante, le mélange-maître de sa couleur est ajouté
          (matière à colorer × dosage de la couleur — Référentiels › Articles › Couleurs).
        </div>
      )}
      {n.statut === 'VALIDEE' && n.nbOfActifs > 0 && <div style={{ ...styles.info, marginTop: '8px' }}>Les modifications s'appliquent aux prochains OF : les OF déjà confirmés gardent leurs composants.</div>}

      <div style={{ display: 'flex', gap: '4px', margin: '16px 0 12px', borderBottom: '1px solid rgba(79,195,247,0.1)', flexWrap: 'wrap' }}>
        {([
          ['composants', `Composants (${n.lignes.length})`], ['operations', `Opérations (${operations.length})`],
          ['sous-produits', `Sous-produits (${n.sousProduits.length})`], ['apercu', 'Structure & coûts'], ['liens', 'Autres nomenclatures'],
        ] as [Onglet, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setOnglet(k)} style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 600,
            color: onglet === k ? '#4FC3F7' : '#5A7A90', borderBottom: `2px solid ${onglet === k ? '#4FC3F7' : 'transparent'}`,
          }}>{l}</button>
        ))}
      </div>

      {onglet === 'composants' && (
        <>
          <Table data={n.lignes} emptyText="Aucun composant"
            columns={[
              { key: 'c', header: 'Composant', render: (l: any) => <div><div style={styles.ref}>{l.composant?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.composant?.designation}</div></div> },
              { key: 't', header: 'Type', width: '120px', render: (l: any) => <BadgeType type={l.composant?.type} /> },
              { key: 'col', header: 'À colorer', width: '90px', render: (l: any) => modifiable
                ? <label title="Matière à colorer : le mélange-maître de la couleur produite est ajouté à l'OF" style={{ cursor: 'pointer', color: l.aColorer ? '#F472B6' : '#3A6278', fontSize: '0.8rem' }}>
                    <input type="checkbox" checked={!!l.aColorer} onChange={e => executer(() => api.put(`/mrp/nomenclatures/${id}/lignes/${l.id}`, { composantId: l.composantId, quantite: Number(l.quantite), aColorer: e.target.checked }))} /> 🎨
                  </label>
                : (l.aColorer ? <span style={{ color: '#F472B6' }}>🎨 oui</span> : '—') },
              { key: 'q', header: 'Quantité', width: '130px', render: (l: any) => (
                <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{fmtQte(l.quantite)} {l.unite}
                  {modifiable && <span style={{ cursor: 'pointer', color: '#4FC3F7', marginLeft: 6 }} title="Modifier" onClick={() => {
                    const v = prompt(`Quantité de ${l.composant?.reference} pour ${fmtQte(n.quantiteBase)} ${n.article?.uniteMesure}`, String(Number(l.quantite)));
                    if (v && Number(v.replace(',', '.')) > 0) executer(() => api.put(`/mrp/nomenclatures/${id}/lignes/${l.id}`, { composantId: l.composantId, quantite: Number(v.replace(',', '.')) }));
                  }}>✎</span>}
                </span>) },
              { key: 'p', header: 'Perte', width: '70px', render: (l: any) => Number(l.tauxPertePct) ? `${Number(l.tauxPertePct)} %` : '—' },
              { key: 'op', header: 'Consommé à l\'opération', width: '210px', render: (l: any) => modifiable && operations.length
                ? <Select value={l.operationId || ''} onChange={v => executer(() => api.put(`/mrp/nomenclatures/${id}/lignes/${l.id}`, { composantId: l.composantId, quantite: Number(l.quantite), operationId: v || null }))} options={opOptions} placeholder="Début de fabrication" />
                : <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{l.operation ? `${l.operation.numeroOp} — ${l.operation.libelle}` : '—'}</span> },
              { key: 'x', header: '', width: '50px', render: (l: any) => modifiable && (
                <Button size="sm" variant="ghost" onClick={() => executer(() => api.delete(`/mrp/nomenclatures/${id}/lignes/${l.id}`))}>✕</Button>) },
            ]}
          />
          {modifiable && (
            <div style={{ marginTop: '10px', background: 'rgba(255,255,255,0.02)', border: '1px dashed rgba(79,195,247,0.2)', borderRadius: '10px', padding: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '2.4fr 0.8fr 0.7fr 1.4fr auto', gap: '8px', alignItems: 'end' }}>
                <div><div style={styles.sous}>Composant</div><ChoixArticle value={ligne.composantId} onChange={v => setLigne(x => ({ ...x, composantId: v }))} exclure={n.articleId} /></div>
                <div><div style={styles.sous}>Quantité</div><Input value={ligne.quantite} onChange={v => setLigne(x => ({ ...x, quantite: v }))} type="number" /></div>
                <div><div style={styles.sous}>Perte %</div><Input value={ligne.tauxPertePct} onChange={v => setLigne(x => ({ ...x, tauxPertePct: v }))} type="number" /></div>
                <div><div style={styles.sous}>Opération</div><Select value={ligne.operationId} onChange={v => setLigne(x => ({ ...x, operationId: v }))} options={opOptions} placeholder={operations.length ? 'Début' : 'Pas de gamme'} /></div>
                <Button disabled={!ligne.composantId || !(Number(ligne.quantite) > 0) || action.isPending} onClick={() => executer(
                  () => api.post(`/mrp/nomenclatures/${id}/lignes`, { composantId: ligne.composantId, quantite: Number(ligne.quantite), tauxPertePct: Number(ligne.tauxPertePct) || 0, operationId: ligne.operationId || undefined, aColorer: ligne.aColorer }),
                  () => setLigne({ composantId: '', quantite: '1', tauxPertePct: '0', operationId: '', aColorer: false }),
                )}>+ Ajouter</Button>
              </div>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#94A3B8', fontSize: '0.8rem', marginTop: 8 }}>
                <input type="checkbox" checked={ligne.aColorer} onChange={e => setLigne(x => ({ ...x, aColorer: e.target.checked }))} />
                🎨 Matière à colorer (plasturgie) : le colorant de la couleur fabriquée est ajouté à l'OF = cette quantité × dosage de la couleur
              </label>
            </div>
          )}
        </>
      )}

      {onglet === 'operations' && (
        n.gamme ? (
          <Table data={operations} emptyText="Gamme sans opération"
            columns={[
              { key: 'n', header: 'N°', width: '60px', render: (o: any) => <b style={{ color: '#4FC3F7' }}>{o.numeroOp}</b> },
              { key: 'l', header: 'Opération', render: (o: any) => <div><div style={{ color: '#C4DCF0' }}>{o.libelle}</div>{o.instructions && <div style={styles.sous}>{o.instructions}</div>}</div> },
              { key: 'p', header: 'Poste', width: '180px', render: (o: any) => <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{o.posteCharge?.code} — {o.posteCharge?.libelle}</span> },
              { key: 't', header: 'Temps (prép. + unit.)', width: '170px', render: (o: any) => <span style={{ color: '#C4DCF0' }}>{Number(o.tempsPreparation)} + {Number(o.tempsUnitaire)} min/u{o.modeDuree === 'CALCULE' && <Badge variant="accent" style={{ marginLeft: 6 }}>calculé</Badge>}</span> },
              { key: 'c', header: 'Composants', width: '110px', render: (o: any) => <span style={{ color: '#5A7A90' }}>{n.lignes.filter((l: any) => l.operationId === o.id).length || '—'}</span> },
            ]} />
        ) : <div style={styles.info}>Pas de gamme : l'OF sera suivi sans ordres de travail. Choisissez une gamme dans les paramètres.</div>
      )}

      {onglet === 'sous-produits' && (
        <>
          <Table data={n.sousProduits} emptyText="Aucun sous-produit (chutes valorisables, coproduits…)"
            columns={[
              { key: 'a', header: 'Sous-produit', render: (s: any) => <div><div style={styles.ref}>{s.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{s.article?.designation}</div></div> },
              { key: 'q', header: 'Quantité', width: '110px', render: (s: any) => `${fmtQte(s.quantite)} ${s.article?.uniteMesure || ''}` },
              { key: 'c', header: 'Part du coût', width: '110px', render: (s: any) => `${Number(s.partCoutPct)} %` },
              { key: 'x', header: '', width: '50px', render: (s: any) => modifiable && <Button size="sm" variant="ghost" onClick={() => executer(() => api.delete(`/mrp/nomenclatures/${id}/sous-produits/${s.id}`))}>✕</Button> },
            ]} />
          {modifiable && (
            <div style={{ marginTop: '10px', display: 'grid', gridTemplateColumns: '2.4fr 0.8fr 0.8fr auto', gap: '8px', alignItems: 'end' }}>
              <div><div style={styles.sous}>Article</div><ChoixArticle value={sousProduit.articleId} onChange={v => setSousProduit(x => ({ ...x, articleId: v }))} exclure={n.articleId} /></div>
              <div><div style={styles.sous}>Quantité</div><Input value={sousProduit.quantite} onChange={v => setSousProduit(x => ({ ...x, quantite: v }))} type="number" /></div>
              <div><div style={styles.sous}>Part du coût %</div><Input value={sousProduit.partCoutPct} onChange={v => setSousProduit(x => ({ ...x, partCoutPct: v }))} type="number" /></div>
              <Button disabled={!sousProduit.articleId || action.isPending} onClick={() => executer(
                () => api.post(`/mrp/nomenclatures/${id}/sous-produits`, { articleId: sousProduit.articleId, quantite: Number(sousProduit.quantite), partCoutPct: Number(sousProduit.partCoutPct) || 0 }),
                () => setSousProduit({ articleId: '', quantite: '1', partCoutPct: '0' }),
              )}>+ Ajouter</Button>
            </div>
          )}
        </>
      )}

      {onglet === 'apercu' && <Apercu id={id} quantiteBase={Number(n.quantiteBase)} />}

      {onglet === 'liens' && <Liens n={n} onOuvrir={onOuvrir} />}

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', marginTop: '20px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          {n.statut === 'BROUILLON' && n.nbOf === 0 && <Button variant="danger" onClick={() => confirm('Supprimer cette nomenclature brouillon ?') && executer(() => api.delete(`/mrp/nomenclatures/${id}`), onClose)}>Supprimer</Button>}
          {n.statut !== 'OBSOLETE' && n.statut !== 'BROUILLON' && <Button variant="ghost" onClick={() => confirm('Archiver ? Elle ne sera plus proposée sur les OF.') && executer(() => api.put(`/mrp/nomenclatures/${id}/archiver`))}>Archiver</Button>}
          <Button variant="ghost" onClick={() => executer(() => api.post(`/mrp/nomenclatures/${id}/dupliquer`).then(r => r.data), r => onOuvrir(r.id))}>Dupliquer</Button>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          {n.statut !== 'VALIDEE' && <Button disabled={!n.lignes.length} onClick={() => executer(() => api.put(`/mrp/nomenclatures/${id}/activer`))}>{n.statut === 'OBSOLETE' ? '↻ Réactiver' : '✓ Activer'}</Button>}
          {n.statut === 'VALIDEE' && n.type !== 'KIT' && <Button onClick={() => navigate(`/production/ordres?nouveau=${n.articleId}&nomenclature=${id}`)}>+ Fabriquer (nouvel OF)</Button>}
        </div>
      </div>

      {parametres && <Parametres n={n} onClose={() => setParametres(false)} />}
    </Modal>
  );
}

function Parametres({ n, onClose }: { n: any; onClose: () => void }) {
  const [f, setF] = useState({
    libelle: n.libelle || '', reference: n.reference || '', quantiteBase: String(Number(n.quantiteBase)), type: n.type, sequence: String(n.sequence),
    gammeId: n.gammeId || '', consommation: n.consommation, disponibiliteRequise: n.disponibiliteRequise, delaiJours: String(n.delaiJours || 0),
    dateDebut: n.dateDebut ? String(n.dateDebut).slice(0, 10) : '', dateFin: n.dateFin ? String(n.dateFin).slice(0, 10) : '',
  });
  const { data: gammes } = useGammes(n.articleId);
  const modifier = useActionMrp((d: any) => api.put(`/mrp/nomenclatures/${n.id}`, d));
  const set = (k: string) => (v: string) => setF(x => ({ ...x, [k]: v }));
  return (
    <Modal title="Paramètres de la nomenclature" onClose={onClose} width="680px">
      <div style={styles.grille('2fr 1fr')}>
        <FormField label="Libellé"><Input value={f.libelle} onChange={set('libelle')} /></FormField>
        <FormField label="Référence"><Input value={f.reference} onChange={set('reference')} /></FormField>
        <FormField label="Type"><Select value={f.type} onChange={set('type')} options={Object.entries(TYPES_NOM).map(([value, t]) => ({ value, label: t.label }))} /></FormField>
        <FormField label="Quantité produite"><Input value={f.quantiteBase} onChange={set('quantiteBase')} type="number" /></FormField>
        <FormField label="Gamme">
          <Select value={f.gammeId} onChange={set('gammeId')} placeholder="Sans gamme"
            options={(Array.isArray(gammes) ? gammes : []).filter((g: any) => g.statut !== 'OBSOLETE').map((g: any) => ({ value: g.id, label: `${g.code} v${g.version}` }))} />
        </FormField>
        <FormField label="Séquence (priorité)"><Input value={f.sequence} onChange={set('sequence')} type="number" /></FormField>
        <FormField label="Consommation"><Select value={f.consommation} onChange={set('consommation')} options={Object.entries(CONSOMMATION).map(([value, label]) => ({ value, label }))} /></FormField>
        <FormField label="Délai de fabrication (j)"><Input value={f.delaiJours} onChange={set('delaiJours')} type="number" /></FormField>
        <FormField label="Production possible">
          <Select value={f.disponibiliteRequise} onChange={set('disponibiliteRequise')} options={[
            { value: 'TOUS', label: 'Quand tous les composants sont disponibles' }, { value: 'PREMIERE_OPERATION', label: 'Dès que ceux de la 1re opération le sont' },
          ]} />
        </FormField>
        <div style={styles.grille('1fr 1fr')}>
          <FormField label="Valable du"><Input value={f.dateDebut} onChange={set('dateDebut')} type="date" /></FormField>
          <FormField label="au"><Input value={f.dateFin} onChange={set('dateFin')} type="date" /></FormField>
        </div>
      </div>
      {f.gammeId !== (n.gammeId || '') && <p style={{ color: '#FCD34D', fontSize: '0.8rem' }}>Changer de gamme efface l'opération de consommation des composants.</p>}
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button disabled={modifier.isPending} onClick={async () => {
          try {
            await modifier.mutateAsync({
              libelle: f.libelle || undefined, reference: f.reference || undefined, type: f.type, quantiteBase: Number(f.quantiteBase),
              sequence: Number(f.sequence) || 0, gammeId: f.gammeId || null, consommation: f.consommation,
              disponibiliteRequise: f.disponibiliteRequise, delaiJours: Number(f.delaiJours) || 0,
              dateDebut: f.dateDebut || null, dateFin: f.dateFin || null,
            });
            onClose();
          } catch (e) { alert(messageErreur(e)); }
        }}>Enregistrer</Button>
      </div>
    </Modal>
  );
}

/** Structure & coûts : arbre multi-niveaux (sous-ensembles fabriqués dépliables) */
function Apercu({ id, quantiteBase }: { id: string; quantiteBase: number }) {
  const [quantite, setQuantite] = useState(String(quantiteBase || 1));
  const [siteId, setSiteId] = useState('');
  const { data: sites } = useSites();
  const { data: a, isLoading } = useApercuNomenclature(id, Number(quantite) || 0, siteId || undefined);
  const [replies, setReplies] = useState<Record<string, boolean>>({});

  const lignes: any[] = [];
  const parcourir = (noeud: any, niveau: number, cle: string) => {
    for (const c of noeud.composants) {
      const k = `${cle}/${c.ligneId}`;
      lignes.push({ ...c, id: k, niveau, cle: k });
      if (c.enfant && !replies[k]) parcourir(c.enfant, niveau + 1, k);
    }
  };
  if (a) parcourir(a, 0, 'r');

  return (
    <div>
      <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', marginBottom: '12px', flexWrap: 'wrap' }}>
        <div style={{ width: '140px' }}><FormField label="Quantité"><Input value={quantite} onChange={setQuantite} type="number" /></FormField></div>
        <div style={{ width: '260px' }}><FormField label="Stock du site"><Select value={siteId} onChange={setSiteId} placeholder="Tous les sites" options={(sites || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.nom}` }))} /></FormField></div>
        {a && (
          <div style={{ display: 'flex', gap: '18px', marginLeft: 'auto', flexWrap: 'wrap' }}>
            <Champ label="Composants">{fmtEur(a.coutComposants)}</Champ>
            <Champ label="Opérations">{fmtEur(a.coutOperations)}</Champ>
            <Champ label="Coût total"><b style={{ color: '#4ADE80' }}>{fmtEur(a.coutTotal)}</b></Champ>
            <Champ label="Coût unitaire">{fmtEur(a.coutUnitaire, 2)}</Champ>
            <Champ label="Délai">{a.delai} j</Champ>
          </div>
        )}
      </div>
      <Table loading={isLoading} data={lignes} emptyText="Aucun composant"
        columns={[
          { key: 'r', header: 'Composant', render: (c: any) => (
            <div style={{ paddingLeft: c.niveau * 22, display: 'flex', gap: '6px', alignItems: 'center' }}>
              {c.enfant
                ? <span style={{ cursor: 'pointer', color: '#4FC3F7', width: 14 }} onClick={() => setReplies(r => ({ ...r, [c.cle]: !r[c.cle] }))}>{replies[c.cle] ? '▸' : '▾'}</span>
                : <span style={{ width: 14 }} />}
              <div><div style={styles.ref}>{c.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.82rem' }}>{c.designation}</div></div>
              {c.sousNomenclature && <Badge variant={c.sousNomenclature.type === 'KIT' ? 'accent' : 'info'}>{c.sousNomenclature.type === 'KIT' ? 'Kit' : 'Fabriqué'}</Badge>}
            </div>) },
          { key: 'q', header: 'Quantité', width: '110px', render: (c: any) => `${fmtQte(c.quantite)} ${c.unite || ''}` },
          { key: 's', header: 'Stock', width: '100px', render: (c: any) => <span style={{ color: c.disponible ? '#4ADE80' : '#FCA5A5' }}>{fmtQte(c.stock)}</span> },
          { key: 'd', header: 'Délai', width: '70px', render: (c: any) => <span style={{ color: '#5A7A90' }}>{c.delai} j</span> },
          { key: 'cu', header: 'Coût unit.', width: '110px', render: (c: any) => <span style={{ color: '#5A7A90' }}>{fmtEur(c.coutUnitaire, 2)}</span> },
          { key: 'c', header: 'Coût', width: '120px', render: (c: any) => <b style={{ color: '#C4DCF0' }}>{fmtEur(c.cout)}</b> },
        ]}
      />
      {a?.operations?.length > 0 && (
        <div style={{ marginTop: '10px' }}>
          <div style={styles.titreSection}>Opérations du produit</div>
          {a.operations.map((o: any) => (
            <div key={o.numeroOp} style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', color: '#94A3B8', fontSize: '0.84rem', borderBottom: '1px solid rgba(79,195,247,0.06)' }}>
              <span>{o.numeroOp} — {o.libelle} <span style={styles.sous}>({o.poste})</span></span>
              <span>{fmtQte(o.minutes)} min · {fmtEur(o.cout)}</span>
            </div>
          ))}
        </div>
      )}
      <p style={styles.sous}>Coût des composants achetés : CUMP, sinon prix d'achat standard. Sous-ensembles fabriqués : coût de leur nomenclature par défaut. Opérations : temps × coût horaire du poste.</p>
    </div>
  );
}

function Liens({ n, onOuvrir }: { n: any; onOuvrir: (id: string) => void }) {
  const { data: casEmploi } = useCasEmploi(n.articleId);
  return (
    <div style={styles.grille('1fr 1fr')}>
      <div>
        <div style={styles.titreSection}>Autres nomenclatures de {n.article?.reference}</div>
        {n.autresNomenclatures.length === 0 && <div style={styles.sous}>Aucune</div>}
        {n.autresNomenclatures.map((a: any) => (
          <div key={a.id} onClick={() => onOuvrir(a.id)} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', cursor: 'pointer', borderBottom: '1px solid rgba(79,195,247,0.06)' }}>
            <span style={{ color: '#C4DCF0' }}>{a.libelle || `v${a.version}`} <span style={styles.sous}>séq. {a.sequence}</span></span>
            <Badge variant={STATUT_NOM[a.statut]?.variant}>{STATUT_NOM[a.statut]?.label}</Badge>
          </div>
        ))}
      </div>
      <div>
        <div style={styles.titreSection}>Cas d'emploi : {n.article?.reference} est composant de</div>
        {(casEmploi || []).length === 0 && <div style={styles.sous}>Aucune nomenclature</div>}
        {(casEmploi || []).map((c: any) => (
          <div key={c.id} onClick={() => onOuvrir(c.id)} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', cursor: 'pointer', borderBottom: '1px solid rgba(79,195,247,0.06)' }}>
            <span style={{ color: '#C4DCF0' }}><span style={styles.ref}>{c.parent_reference}</span> {c.libelle}</span>
            <span style={styles.sous}>× {fmtQte(c.quantite)} {c.unite || ''}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
