import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  useOfs, useOf, useComposantsOf, useCoutsOf, useNomenclaturesArticle, useActionMrp, messageErreur, api,
} from '../../hooks/useMrp';
import { useConsommationsOf } from '../../hooks/useProduction';
import { useSites, useCouleurs } from '../../hooks/useReferentiels';
import { BadgeType, Pastille } from '../../components/ArticleInfos';
import { PersonnelOf, SequenceTeintes } from './OfPersonnelTeintes';
import OfOperationsTab from './OfOperationsTab';
import { ChoixArticle } from './Nomenclatures';
import { Table, Badge, Button, Modal, Select, FormField, Input, KpiCard, SearchInput } from '../../components/ui';
import { fmtEur, fmtQte, fmtDate, styles, Champ } from '../ventes/commun';

// ═══════════════════════════════════════════════════════════════════════════
// Ordres de fabrication (inspiré d'Odoo) :
// Brouillon → Confirmé → En cours → À clôturer → Fait
// ═══════════════════════════════════════════════════════════════════════════

export const STATUT_OF: Record<string, { label: string; variant: any }> = {
  PLANIFIE: { label: 'Brouillon', variant: 'neutral' },
  VALIDE: { label: 'Confirmé', variant: 'info' },
  LANCE: { label: 'Confirmé', variant: 'info' },
  EN_COURS: { label: 'En cours', variant: 'warning' },
  SUSPENDU: { label: 'Bloqué', variant: 'danger' },
  TERMINE: { label: 'À clôturer', variant: 'accent' },
  CLOS: { label: 'Fait', variant: 'success' },
  ANNULE: { label: 'Annulé', variant: 'neutral' },
};
const DISPO: Record<string, { label: string; variant: any }> = {
  RESERVE: { label: 'Réservé', variant: 'success' },
  PRET: { label: 'Disponible', variant: 'success' },
  PARTIEL: { label: 'Partiel', variant: 'warning' },
  EN_ATTENTE: { label: 'Non disponible', variant: 'danger' },
};
const DISPO_COMPOSANT: Record<string, { label: string; couleur: string }> = {
  RESERVE: { label: 'Réservé', couleur: '#4ADE80' }, DISPONIBLE: { label: 'Disponible', couleur: '#4ADE80' },
  PARTIEL: { label: 'Partiel', couleur: '#FCD34D' }, INDISPONIBLE: { label: 'Manquant', couleur: '#FCA5A5' }, CONSOMME: { label: 'Consommé', couleur: '#94A3B8' },
};
const ETAPES = [
  { cle: 'BROUILLON', label: 'Brouillon', statuts: ['PLANIFIE'] },
  { cle: 'CONFIRME', label: 'Confirmé', statuts: ['VALIDE', 'LANCE'] },
  { cle: 'EN_COURS', label: 'En cours', statuts: ['EN_COURS', 'SUSPENDU'] },
  { cle: 'A_CLOTURER', label: 'À clôturer', statuts: ['TERMINE'] },
  { cle: 'FAIT', label: 'Fait', statuts: ['CLOS'] },
];
const PRIORITES = [{ value: '1', label: '★★★ Urgente' }, { value: '2', label: '★★ Haute' }, { value: '3', label: '★ Normale' }, { value: '4', label: 'Basse' }, { value: '5', label: 'Très basse' }];
const etoiles = (p: number) => (p <= 1 ? '★★★' : p === 2 ? '★★' : p === 3 ? '★' : '');

function BarreStatut({ statut }: { statut: string }) {
  if (statut === 'ANNULE') return <Badge variant="neutral">Annulé</Badge>;
  const idx = ETAPES.findIndex(e => e.statuts.includes(statut));
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '2px', flexWrap: 'wrap' }}>
      {ETAPES.map((e, i) => (
        <div key={e.cle} style={{
          padding: '4px 12px', fontSize: '0.75rem', fontWeight: 700,
          clipPath: 'polygon(0 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 0 100%, 8px 50%)',
          background: i === idx ? 'rgba(79,195,247,0.25)' : i < idx ? 'rgba(74,222,128,0.12)' : 'rgba(255,255,255,0.04)',
          color: i === idx ? '#4FC3F7' : i < idx ? '#4ADE80' : '#3A6278',
        }}>{e.label}{i === idx && statut === 'SUSPENDU' ? ' (bloqué)' : ''}</div>
      ))}
    </div>
  );
}

export default function OrdresFabricationPage() {
  const [sp, setSp] = useSearchParams();
  const [recherche, setRecherche] = useState('');
  const [statut, setStatut] = useState('');
  const [enCours, setEnCours] = useState('true');
  const [typeArticle, setTypeArticle] = useState('');
  const [couleurId, setCouleurId] = useState('');
  const [vue, setVue] = useState<'liste' | 'teintes'>(sp.get('vue') === 'teintes' ? 'teintes' : 'liste');
  const { data: couleurs } = useCouleurs();
  const { data, isLoading } = useOfs({ recherche, statut, enCours: statut ? undefined : enCours, typeArticle, couleurId, limit: 100 });
  const [ouvert, setOuvert] = useState<string | null>(sp.get('id'));
  const [nouveau, setNouveau] = useState<null | { articleId?: string; nomenclatureId?: string }>(
    sp.get('nouveau') ? { articleId: sp.get('nouveau') || undefined, nomenclatureId: sp.get('nomenclature') || undefined } : null);
  useEffect(() => { setOuvert(sp.get('id')); }, [sp]);
  const ouvrir = (id: string | null) => { setOuvert(id); setSp(id ? { id } : {}); };

  const liste: any[] = data?.data || [];
  const nb = (s: string[]) => liste.filter(o => s.includes(o.statut)).length;
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const enRetard = liste.filter(o => o.dateFinPrevue && String(o.dateFinPrevue).slice(0, 10) < aujourdhui && !['CLOS', 'ANNULE'].includes(o.statut));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Ordres de fabrication</h1>
          <p className="page-subtitle">Brouillon → Confirmé → En cours → À clôturer → Fait</p>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button variant={vue === 'liste' ? 'secondary' : 'ghost'} onClick={() => setVue('liste')}>Liste</Button>
          <Button variant={vue === 'teintes' ? 'secondary' : 'ghost'} onClick={() => setVue('teintes')}>🎨 Ordre des couleurs</Button>
          <Button onClick={() => setNouveau({})}>+ Nouvel OF</Button>
        </div>
      </div>

      {vue === 'teintes' ? <SequenceTeintes onOuvrir={ouvrir} /> : <>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="Brouillons" value={nb(['PLANIFIE'])} variant="neutral" icon="📝" />
        <KpiCard label="Confirmés" value={nb(['VALIDE', 'LANCE'])} variant="info" icon="📋" />
        <KpiCard label="En cours" value={nb(['EN_COURS', 'SUSPENDU'])} variant="warning" icon="⚙️" />
        <KpiCard label="À clôturer" value={nb(['TERMINE'])} variant="accent" icon="🏁" />
        <KpiCard label="Composants manquants" value={liste.filter(o => o.disponibilite === 'EN_ATTENTE' || o.disponibilite === 'PARTIEL').length} variant="danger" icon="⚠️" />
        <KpiCard label="En retard" value={enRetard.length} variant={enRetard.length ? 'danger' : 'success'} icon="⏰" />
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px' }}><SearchInput value={recherche} onChange={setRecherche} placeholder="N° OF, produit…" /></div>
        <Select value={statut} onChange={setStatut} placeholder="Tous les statuts"
          options={Object.entries(STATUT_OF).filter(([k]) => k !== 'LANCE').map(([value, s]) => ({ value, label: s.label }))} />
        {!statut && <Select value={enCours} onChange={setEnCours} options={[{ value: 'true', label: 'À faire seulement' }, { value: '', label: 'Tous' }]} />}
        <Select value={typeArticle} onChange={setTypeArticle} placeholder="Produits finis et semi-finis"
          options={[{ value: 'PF', label: 'Produits finis' }, { value: 'SF', label: 'Semi-finis' }]} />
        {(couleurs || []).length > 0 && <Select value={couleurId} onChange={setCouleurId} placeholder="Toutes les couleurs"
          options={(couleurs || []).map((c: any) => ({ value: c.id, label: c.libelle }))} />}
      </div>

      <Table loading={isLoading} data={liste} emptyText="Aucun ordre de fabrication" onRowClick={(r: any) => ouvrir(r.id)}
        columns={[
          { key: 'ref', header: 'Référence', width: '170px', render: (r: any) => (
            <div><span style={styles.ref}>{r.reference}</span>{r.priorite <= 2 && <span style={{ color: '#FCD34D', marginLeft: 6 }}>{etoiles(r.priorite)}</span>}</div>) },
          { key: 'article', header: 'Produit', render: (r: any) => (
            <div>
              <div style={{ color: '#C4DCF0', display: 'flex', gap: 6, alignItems: 'center' }}>
                <Pastille couleur={r.article?.couleur} />{r.article?.reference} <BadgeType type={r.article?.type} court />
                {r.ofParentId && <span style={{ color: '#A78BFA', fontSize: '0.72rem' }} title="Semi-fini fabriqué pour un autre OF">↳ pour un OF</span>}
              </div>
              <div style={styles.sous}>{r.article?.designation}</div>
            </div>) },
          { key: 'nom', header: 'Nomenclature', width: '170px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{r.nomenclatureVersion?.libelle || (r.nomenclatureVersion ? `v${r.nomenclatureVersion.version}` : '—')}</span> },
          { key: 'q', header: 'Quantité', width: '120px', render: (r: any) => (
            <span style={{ color: '#C4DCF0' }}>{r.statut === 'CLOS' ? <><b style={{ color: '#4ADE80' }}>{fmtQte(r.quantiteProduite)}</b> / </> : ''}{fmtQte(r.quantitePrevue)} <span style={styles.sous}>{r.article?.uniteMesure}</span></span>) },
          { key: 'date', header: 'Fin prévue', width: '110px', render: (r: any) => (
            <span style={{ color: enRetard.includes(r) ? '#FCA5A5' : '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateFinPrevue ? String(r.dateFinPrevue).slice(0, 10) : r.dateDebutPrevue ? String(r.dateDebutPrevue).slice(0, 10) : null)}</span>) },
          { key: 'pers', header: 'Personnel', width: '160px', render: (r: any) => (r.responsable || r.operateurs?.length)
            ? <div style={{ fontSize: '0.78rem' }}>
                {r.responsable && <div style={{ color: '#C4DCF0' }}>👤 {r.responsable}</div>}
                {r.operateurs?.length > 0 && <div style={{ color: '#5A7A90' }}>👷 {r.operateurs.join(', ')}</div>}
              </div>
            : <span style={{ color: '#2D4A5E' }}>—</span> },
          { key: 'dispo', header: 'Composants', width: '130px', render: (r: any) => r.disponibilite ? <Badge variant={DISPO[r.disponibilite]?.variant}>{DISPO[r.disponibilite]?.label}</Badge> : <span style={{ color: '#2D4A5E' }}>—</span> },
          { key: 'statut', header: 'Statut', width: '110px', render: (r: any) => <Badge variant={STATUT_OF[r.statut]?.variant}>{STATUT_OF[r.statut]?.label}</Badge> },
        ]}
      />

      </>}

      {nouveau && <NouvelOf init={nouveau} onClose={() => { setNouveau(null); if (sp.get('nouveau')) setSp({}); }} onCree={id => { setNouveau(null); ouvrir(id); }} />}
      {ouvert && <DetailOf id={ouvert} onClose={() => ouvrir(null)} onOuvrir={ouvrir} />}
    </div>
  );
}

function NouvelOf({ init, onClose, onCree }: { init: { articleId?: string; nomenclatureId?: string }; onClose: () => void; onCree: (id: string) => void }) {
  const { data: sites } = useSites();
  const [f, setF] = useState({
    articleId: init.articleId || '', nomenclatureVersionId: init.nomenclatureId || '', quantitePrevue: '1', siteId: '',
    dateDebutPrevue: '', dateFinPrevue: '', priorite: '3', confirmer: true,
  });
  const { data: nomenclatures } = useNomenclaturesArticle(f.articleId || undefined);
  const creer = useActionMrp((d: any) => api.post('/ordres-fabrication', d).then(r => r.data));
  const set = (k: string) => (v: any) => setF(x => ({ ...x, [k]: v }));
  const noms: any[] = nomenclatures || [];

  // Nomenclature proposée : celle de plus petite séquence
  useEffect(() => {
    if (noms.length && !noms.some(n => n.id === f.nomenclatureVersionId)) setF(x => ({ ...x, nomenclatureVersionId: (noms.find(n => n.par_defaut) || noms[0]).id }));
  }, [noms, f.nomenclatureVersionId]);
  useEffect(() => { if (!f.siteId && sites?.length) setF(x => ({ ...x, siteId: sites[0].id })); }, [sites, f.siteId]);

  const choisie = noms.find(n => n.id === f.nomenclatureVersionId);
  return (
    <Modal title="Nouvel ordre de fabrication" onClose={onClose} width="640px">
      <FormField label="Produit à fabriquer (produit fini ou semi-fini, dans sa couleur)" required>
        <ChoixArticle value={f.articleId} onChange={v => setF(x => ({ ...x, articleId: v, nomenclatureVersionId: '' }))} filtres={{ fabrique: 'true', exclureModeles: 'true' }} />
      </FormField>
      {f.articleId && noms.length === 0 && <div style={{ ...styles.info, color: '#FCD34D', marginBottom: '10px' }}>Ce produit n'a aucune nomenclature active : créez-la dans Production › Nomenclatures.</div>}
      {noms.length > 0 && (
        <FormField label={`Nomenclature${noms.length > 1 ? ` (${noms.length} disponibles)` : ''}`} required>
          <Select value={f.nomenclatureVersionId} onChange={set('nomenclatureVersionId')}
            options={noms.filter(n => n.type !== 'KIT').map(n => ({ value: n.id, label: `${n.libelle || `v${n.version}`}${n.par_defaut ? ' (par défaut)' : ''}${n.du_modele ? ` · du modèle ${n.modele_reference}` : ''} — séq. ${n.sequence}${n.gamme_code ? ` · gamme ${n.gamme_code}` : ''}` }))} />
        </FormField>
      )}
      {choisie?.du_modele && choisie?.avec_colorant && <div style={{ ...styles.info, marginBottom: '10px' }}>🎨 Nomenclature du modèle {choisie.modele_reference} : le colorant de la couleur choisie sera ajouté aux composants à la confirmation.</div>}
      <div style={styles.grille('1fr 1fr 1fr')}>
        <FormField label="Quantité" required><Input value={f.quantitePrevue} onChange={set('quantitePrevue')} type="number" /></FormField>
        <FormField label="Site" required><Select value={f.siteId} onChange={set('siteId')} options={(sites || []).map((s: any) => ({ value: s.id, label: s.code }))} /></FormField>
        <FormField label="Priorité"><Select value={f.priorite} onChange={set('priorite')} options={PRIORITES} /></FormField>
        <FormField label="Début prévu"><Input value={f.dateDebutPrevue} onChange={set('dateDebutPrevue')} type="date" /></FormField>
        <FormField label="Fin prévue"><Input value={f.dateFinPrevue} onChange={set('dateFinPrevue')} type="date" /></FormField>
      </div>
      {choisie && <p style={styles.sous}>Consommation : {choisie.consommation === 'STRICT' ? 'stricte' : choisie.consommation === 'FLEXIBLE' ? 'flexible' : 'avec avertissement'} · base {fmtQte(choisie.quantite_base)}.</p>}
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', color: '#C4DCF0', fontSize: '0.85rem', margin: '4px 0 12px' }}>
        <input type="checkbox" checked={f.confirmer} onChange={e => set('confirmer')(e.target.checked)} />
        Confirmer tout de suite (génère les composants et les ordres de travail)
      </label>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button disabled={!f.articleId || !f.nomenclatureVersionId || !f.siteId || !(Number(f.quantitePrevue) > 0) || creer.isPending} onClick={async () => {
          try {
            const of = await creer.mutateAsync({
              articleId: f.articleId, nomenclatureVersionId: f.nomenclatureVersionId, siteId: f.siteId, quantitePrevue: Number(f.quantitePrevue),
              priorite: Number(f.priorite), dateDebutPrevue: f.dateDebutPrevue || undefined, dateFinPrevue: f.dateFinPrevue || undefined, confirmer: f.confirmer,
            });
            onCree(of.id);
          } catch (e) { alert(messageErreur(e)); }
        }}>Créer</Button>
      </div>
    </Modal>
  );
}

type Onglet = 'composants' | 'travail' | 'personnel' | 'sous-produits' | 'couts' | 'infos';

function DetailOf({ id, onClose, onOuvrir }: { id: string; onClose: () => void; onOuvrir: (id: string) => void }) {
  const navigate = useNavigate();
  const { data: of, isLoading } = useOf(id);
  const { data: comp } = useComposantsOf(id);
  const action = useActionMrp((fn: () => Promise<any>) => fn());
  const [onglet, setOnglet] = useState<Onglet | null>(null);
  const [produire, setProduire] = useState(false);
  const [rebut, setRebut] = useState(false);
  const [ajout, setAjout] = useState({ articleId: '', qtePrevue: '1' });

  if (isLoading || !of) return <Modal title="Ordre de fabrication" onClose={onClose} width="1100px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const tab: Onglet = onglet ?? (['EN_COURS', 'TERMINE'].includes(of.statut) && of.gammeId ? 'travail' : 'composants');
  const brouillon = of.statut === 'PLANIFIE';
  const confirme = ['VALIDE', 'LANCE', 'EN_COURS', 'TERMINE'].includes(of.statut);
  const fini = ['CLOS', 'ANNULE'].includes(of.statut);
  const composants: any[] = comp?.composants || [];
  const executer = async (fn: () => Promise<any>, apres?: (r: any) => void) => {
    try { const r = await action.mutateAsync(fn); apres?.(r); } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <Modal title={`${of.reference} — ${of.article?.reference}${of.article?.couleur ? ` (${of.article.couleur.libelle})` : ''}`} onClose={onClose} width="1100px">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {brouillon && composants.length === 0 && <Button variant="secondary" disabled={action.isPending} onClick={() => executer(() => api.put(`/ordres-fabrication/${id}/preparer`))}>Compléter le détail</Button>}
          {brouillon && <Button onClick={() => executer(() => api.put(`/ordres-fabrication/${id}/confirmer`))}>Confirmer</Button>}
          {confirme && of.statut !== 'TERMINE' && comp?.disponibilite !== 'RESERVE' && (
            <Button variant="secondary" onClick={() => executer(() => api.put(`/ordres-fabrication/${id}/reserver`))}>Vérifier la disponibilité</Button>
          )}
          {confirme && composants.some(c => Number(c.qteReservee) > 0) && (
            <Button variant="ghost" onClick={() => executer(() => api.put(`/ordres-fabrication/${id}/liberer`))}>Annuler la réservation</Button>
          )}
          {(confirme || brouillon) && <Button onClick={() => setProduire(true)}>{of.statut === 'TERMINE' ? '✓ Marquer comme fait' : '▶ Produire'}</Button>}
          {confirme && <Button variant="ghost" onClick={() => setRebut(true)}>Rebut</Button>}
          {confirme && <Button variant="ghost" onClick={() => { const m = prompt('Motif du blocage', ''); if (m !== null) executer(() => api.put(`/ordres-fabrication/${id}/suspendre`, { motif: m || 'Bloqué' })); }}>Bloquer</Button>}
          {of.statut === 'SUSPENDU' && <Button onClick={() => executer(() => api.put(`/ordres-fabrication/${id}/reprendre`))}>▶ Débloquer</Button>}
          {!fini && <Button variant="danger" onClick={() => confirm('Annuler cet OF ? Les réservations sont libérées.') && executer(() => api.put(`/ordres-fabrication/${id}/annuler`))}>Annuler</Button>}
        </div>
        <BarreStatut statut={of.statut} />
      </div>
      {of.statut === 'SUSPENDU' && of.motifSuspension && <div style={{ color: '#FCA5A5', fontSize: '0.82rem', marginTop: '8px' }}>Bloqué : {of.motifSuspension}</div>}

      <div style={{ ...styles.grille('repeat(6, minmax(110px, auto))'), marginTop: '16px' }}>
        <Champ label="Produit">
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}><Pastille couleur={of.article?.couleur} />{of.article?.designation} <BadgeType type={of.article?.type} /></span>
        </Champ>
        <Champ label="Quantité">
          {of.statut === 'CLOS' ? <><b style={{ color: '#4ADE80' }}>{fmtQte(of.quantiteProduite)}</b> / </> : ''}
          {fmtQte(of.quantitePrevue)} {of.article?.uniteMesure}
          {!fini && <span style={{ cursor: 'pointer', color: '#4FC3F7', marginLeft: 6 }} title="Modifier la quantité" onClick={() => {
            const v = prompt('Quantité à produire (les composants sont recalculés au prorata)', String(Number(of.quantitePrevue)));
            if (v && Number(v.replace(',', '.')) > 0) executer(() => api.put(`/ordres-fabrication/${id}`, { quantitePrevue: Number(v.replace(',', '.')) }));
          }}>✎</span>}
        </Champ>
        <Champ label="Nomenclature">
          {of.nomenclatureVersion
            ? <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => navigate(`/production/nomenclatures?id=${of.nomenclatureVersionId}`)}>{of.nomenclatureVersion.libelle || `v${of.nomenclatureVersion.version}`}</span> : '—'}
        </Champ>
        <Champ label="Gamme">{of.gamme ? `${of.gamme.code} v${of.gamme.version}` : '—'}</Champ>
        <Champ label="Planifié">{fmtDate(of.dateDebutPrevue ? String(of.dateDebutPrevue).slice(0, 10) : null)} → {fmtDate(of.dateFinPrevue ? String(of.dateFinPrevue).slice(0, 10) : null)}</Champ>
        <Champ label="Site / priorité">{of.site?.code} · <span style={{ color: '#FCD34D' }}>{etoiles(of.priorite) || PRIORITES.find(p => p.value === String(of.priorite))?.label}</span></Champ>
      </div>
      {(of.origine || of.reliquats?.length > 0 || of.lotPf || of.parent || of.enfants?.length > 0 || of.responsable) && (
        <div style={{ ...styles.sous, marginTop: '8px', display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
          {of.responsable && <span>Responsable : <b style={{ color: '#C4DCF0' }}>{of.responsable.prenom} {of.responsable.nom}</b></span>}
          {of.parent && <span>Semi-fini pour <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(of.parent.id)}>{of.parent.reference}</span> ({of.parent.article})</span>}
          {of.enfants?.map((e: any) => <span key={e.id}>OF semi-fini : <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(e.id)}>{e.reference}</span> {e.article} × {fmtQte(e.quantite_prevue)} ({STATUT_OF[e.statut]?.label})</span>)}
          {of.origine && <span>Reliquat de <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(of.origine.id)}>{of.origine.reference}</span></span>}
          {of.reliquats?.map((r: any) => <span key={r.id}>Reliquat : <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(r.id)}>{r.reference}</span> ({fmtQte(r.quantite_prevue)}, {STATUT_OF[r.statut]?.label})</span>)}
          {of.lotPf && <span>Lot produit : <b style={{ color: '#C4DCF0' }}>{of.lotPf.numero}</b></span>}
        </div>
      )}

      <div style={{ display: 'flex', gap: '4px', margin: '16px 0 12px', borderBottom: '1px solid rgba(79,195,247,0.1)', flexWrap: 'wrap' }}>
        {([
          ['composants', `Composants${composants.length ? ` (${composants.length})` : ''}`],
          ['travail', 'Ordres de travail'],
          ['personnel', 'Personnel'],
          ['sous-produits', `Sous-produits${comp?.sousProduits?.length ? ` (${comp.sousProduits.length})` : ''}`],
          ['couts', 'Coûts & traçabilité'],
        ] as [Onglet, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setOnglet(k)} style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: '8px 12px', fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 600,
            color: tab === k ? '#4FC3F7' : '#5A7A90', borderBottom: `2px solid ${tab === k ? '#4FC3F7' : 'transparent'}`,
          }}>{l}</button>
        ))}
        {comp?.disponibilite && <span style={{ marginLeft: 'auto', alignSelf: 'center' }}><Badge variant={DISPO[comp.disponibilite]?.variant}>Composants : {DISPO[comp.disponibilite]?.label}</Badge></span>}
      </div>

      {tab === 'composants' && (
          brouillon && composants.length === 0 ? (
          <div style={styles.info}>Ce brouillon n’a pas encore ses composants. Cliquez sur « Compléter le détail » pour calculer les composants, sous-produits et opérations de la nomenclature sans confirmer l’OF.</div>
        ) : (
          <>
            <Table data={composants} emptyText="Aucun composant"
              columns={[
                { key: 'a', header: 'Composant', render: (c: any) => (
                  <div><div style={styles.ref}>{c.article?.reference} <BadgeType type={c.article?.type} court />
                      {c.fabrique && <span style={{ color: '#A78BFA', fontSize: '0.72rem', marginLeft: 6 }}>fabriqué</span>}
                      {!c.ligneNomenclatureId && !c.ajouteManuellement && <span style={{ color: '#F472B6', fontSize: '0.72rem', marginLeft: 6 }}>🎨 colorant</span>}
                      {c.ajouteManuellement && <span style={{ ...styles.sous, marginLeft: 6 }}>ajouté</span>}</div>
                    <div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{c.article?.designation}</div>
                    {c.operationGamme && <div style={styles.sous}>Op. {c.operationGamme.numeroOp} — {c.operationGamme.libelle}</div>}
                    {c.ofEnfants?.map((e: any) => <div key={e.id} style={{ fontSize: '0.75rem' }}>↳ <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(e.id)}>{e.reference}</span> <span style={styles.sous}>× {fmtQte(e.quantite)} · {STATUT_OF[e.statut]?.label}</span></div>)}</div>) },
                { key: 'p', header: 'À consommer', width: '130px', render: (c: any) => (
                  <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{fmtQte(c.qtePrevue)} {c.article?.uniteMesure}
                    {!fini && <span style={{ cursor: 'pointer', color: '#4FC3F7', marginLeft: 6 }} onClick={() => {
                      const v = prompt(`Quantité de ${c.article?.reference} à consommer`, String(Number(c.qtePrevue)));
                      if (v !== null && Number(v.replace(',', '.')) >= 0) executer(() => api.put(`/ordres-fabrication/${id}/composants/${c.id}`, { qtePrevue: Number(v.replace(',', '.')) }));
                    }}>✎</span>}</span>) },
                { key: 'r', header: 'Réservé', width: '90px', render: (c: any) => <span style={{ color: Number(c.qteReservee) > 0 ? '#4ADE80' : '#3A6278' }}>{fmtQte(c.qteReservee)}</span> },
                { key: 'd', header: 'Stock dispo.', width: '100px', render: (c: any) => c.disponible !== undefined ? <span style={{ color: '#5A7A90' }}>{fmtQte(c.disponible)}</span> : '—' },
                { key: 'c', header: 'Consommé', width: '140px', render: (c: any) => (
                  <div><span style={{ color: Number(c.qteConsommee) > 0 ? '#C4DCF0' : '#3A6278' }}>{fmtQte(c.qteConsommee)}</span>
                    {c.lotsConsommes?.filter((l: any) => l.lot).map((l: any) => <div key={l.lot} style={styles.sous}>{l.lot} : {fmtQte(l.quantite)}</div>)}</div>) },
                { key: 's', header: '', width: '100px', render: (c: any) => c.statutDispo && <span style={{ color: DISPO_COMPOSANT[c.statutDispo]?.couleur, fontSize: '0.8rem', fontWeight: 600 }}>{DISPO_COMPOSANT[c.statutDispo]?.label}</span> },
                { key: 'x', header: '', width: '50px', render: (c: any) => !fini && Number(c.qteConsommee) === 0 && (
                  <Button size="sm" variant="ghost" onClick={() => executer(() => api.delete(`/ordres-fabrication/${id}/composants/${c.id}`))}>✕</Button>) },
              ]}
            />
            {!fini && composants.some(c => c.fabrique) && (
              <div style={{ marginTop: '10px', display: 'flex', gap: '10px', alignItems: 'center', background: 'rgba(167,139,250,0.06)', border: '1px solid rgba(167,139,250,0.25)', borderRadius: '8px', padding: '8px 12px' }}>
                <span style={{ color: '#C4B5FD', fontSize: '0.82rem', flex: 1 }}>
                  Semi-finis fabriqués : {composants.filter(c => c.fabrique).map(c => c.article?.reference).join(', ')}. Ce qui manque en stock peut être lancé en OF enfants (terminés avant le début de cet OF).
                </span>
                <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => executer(() => api.post(`/ordres-fabrication/${id}/of-semi-finis`, {}).then(r => r.data), (r: any) => {
                  alert(r.crees.length
                    ? `OF créés : ${r.crees.map((c: any) => `${c.reference} (${c.article} × ${c.quantite})`).join(', ')}`
                    : `Aucun OF à créer${r.ignores.length ? ` : ${r.ignores.map((x: any) => `${x.article} ${x.raison}`).join(', ')}` : ''}.`);
                })}>Créer les OF des semi-finis</Button>
              </div>
            )}
            {!fini && (
              <div style={{ marginTop: '10px', display: 'grid', gridTemplateColumns: '2.6fr 0.8fr auto', gap: '8px', alignItems: 'end' }}>
                <div><div style={styles.sous}>Ajouter un composant</div><ChoixArticle value={ajout.articleId} onChange={v => setAjout(x => ({ ...x, articleId: v }))} exclure={of.articleId} /></div>
                <div><div style={styles.sous}>Quantité</div><Input value={ajout.qtePrevue} onChange={v => setAjout(x => ({ ...x, qtePrevue: v }))} type="number" /></div>
                <Button disabled={!ajout.articleId || action.isPending} onClick={() => executer(
                  () => api.post(`/ordres-fabrication/${id}/composants`, { articleId: ajout.articleId, qtePrevue: Number(ajout.qtePrevue) || 0 }),
                  () => setAjout({ articleId: '', qtePrevue: '1' }))}>+ Ajouter</Button>
              </div>
            )}
          </>
        )
      )}

      {tab === 'travail' && (of.gammeId ? (brouillon && composants.length === 0
        ? <div style={styles.info}>Cliquez sur « Compléter le détail » pour préparer les opérations de la gamme {of.gamme?.code} sans confirmer l’OF.</div>
        : <><div style={styles.info}>Les opérations de la gamme {of.gamme?.code} sont préparées. Elles pourront être démarrées après confirmation de l’OF.</div><OfOperationsTab of={of} /></>)
        : <div style={styles.info}>Pas de gamme : pas d'ordres de travail (production déclarée globalement).</div>)}

      {tab === 'personnel' && <PersonnelOf of={of} />}

      {tab === 'sous-produits' && (
        <Table data={comp?.sousProduits || []} emptyText="Aucun sous-produit"
          columns={[
            { key: 'a', header: 'Sous-produit', render: (s: any) => <div><div style={styles.ref}>{s.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{s.article?.designation}</div></div> },
            { key: 'p', header: 'Prévu', width: '110px', render: (s: any) => fmtQte(s.qtePrevue) },
            { key: 'r', header: 'Produit', width: '110px', render: (s: any) => <span style={{ color: '#4ADE80' }}>{fmtQte(s.qteProduite)}</span> },
            { key: 'c', header: 'Part du coût', width: '110px', render: (s: any) => `${Number(s.partCoutPct)} %` },
          ]} />
      )}

      {tab === 'couts' && <CoutsTracabilite id={id} of={of} />}

      {produire && <Produire of={of} composants={composants} sousProduits={comp?.sousProduits || []} onClose={() => setProduire(false)} onFait={(r) => { setProduire(false); if (r?.reliquat && confirm(`Reliquat ${r.reliquat.reference} créé pour ${fmtQte(r.reliquat.quantite)}. L'ouvrir ?`)) onOuvrir(r.reliquat.id); }} />}
      {rebut && <Rebut of={of} composants={composants} onClose={() => setRebut(false)} />}
    </Modal>
  );
}

function CoutsTracabilite({ id, of }: { id: string; of: any }) {
  const { data: c } = useCoutsOf(id);
  const { data: consommations } = useConsommationsOf(id);
  return (
    <div>
      {c && (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem', marginBottom: '16px' }}>
          <thead><tr style={{ color: '#5A7A90', textAlign: 'right' }}><th style={{ textAlign: 'left', padding: '6px' }}></th><th>Prévu</th><th>Réel</th><th>Écart</th></tr></thead>
          <tbody>
            {[['Matières', c.matieres], ['Main-d\'œuvre', c.mainOeuvre], ['Total', c.total]].map(([l, v]: any) => (
              <tr key={l} style={{ borderTop: '1px solid rgba(79,195,247,0.08)', textAlign: 'right', color: '#C4DCF0', fontWeight: l === 'Total' ? 700 : 400 }}>
                <td style={{ textAlign: 'left', padding: '6px', color: '#94A3B8' }}>{l}</td>
                <td>{fmtEur(v.theorique)}</td><td>{fmtEur(v.reel)}</td>
                <td style={{ color: v.reel - v.theorique > 0.005 ? '#FCA5A5' : '#4ADE80' }}>{of.statut === 'CLOS' ? fmtEur(v.reel - v.theorique) : '—'}</td>
              </tr>
            ))}
            <tr style={{ borderTop: '1px solid rgba(79,195,247,0.15)', textAlign: 'right', color: '#94A3B8' }}>
              <td style={{ textAlign: 'left', padding: '6px' }}>Coût unitaire</td><td>{fmtEur(c.unitaire.theorique, 2)}</td><td>{c.unitaire.reel != null ? fmtEur(c.unitaire.reel, 2) : '—'}</td><td></td>
            </tr>
          </tbody>
        </table>
      )}
      <div style={styles.titreSection}>Traçabilité : lots consommés{of.lotPf ? ` → lot produit ${of.lotPf.numero}` : ''}</div>
      <Table data={consommations || []} emptyText="Aucune consommation enregistrée"
        columns={[
          { key: 'd', header: 'Date', width: '140px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{new Date(r.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span> },
          { key: 'a', header: 'Composant', render: (r: any) => <span style={styles.ref}>{r.article?.reference}</span> },
          { key: 'l', header: 'Lot', width: '170px', render: (r: any) => <span style={{ color: '#C4DCF0', fontFamily: 'monospace', fontSize: '0.8rem' }}>{r.lot?.numero || '—'}</span> },
          { key: 'q', header: 'Quantité', width: '110px', render: (r: any) => <b style={{ color: '#C4DCF0' }}>{fmtQte(r.qteReelle)}</b> },
        ]} />
    </div>
  );
}

/** Produire / marquer comme fait : quantité, lot, consommations (prorata modifiable), sous-produits, reliquat */
function Produire({ of, composants, sousProduits, onClose, onFait }: { of: any; composants: any[]; sousProduits: any[]; onClose: () => void; onFait: (r: any) => void }) {
  const prevue = Number(of.quantitePrevue);
  const declare = Number(of.quantiteProduite) || 0;
  const [quantite, setQuantite] = useState(String(declare > 0 && declare <= prevue ? declare : prevue));
  const [rebut, setRebut] = useState(String(Number(of.quantiteRebut) || 0));
  const [lot, setLot] = useState(`LOT-${of.reference}`);
  const [dluo, setDluo] = useState('');
  const [reliquat, setReliquat] = useState(true);
  const [saisie, setSaisie] = useState<Record<string, string>>({});
  const [ecarts, setEcarts] = useState<any[] | null>(null);
  const produire = useActionMrp((d: any) => api.post(`/ordres-fabrication/${of.id}/produire`, d).then(r => r.data));

  const q = Number(quantite) || 0;
  const ratio = Math.min(1, q / prevue);
  const proposees = useMemo(() => Object.fromEntries(composants.map(c => [c.id, Math.max(0, Math.round((Number(c.qtePrevue) * ratio - Number(c.qteConsommee)) * 10000) / 10000)])), [composants, ratio]);
  const reste = Math.round((prevue - q) * 1000) / 1000;

  const envoyer = async (confirmerEcart = false) => {
    try {
      const r = await produire.mutateAsync({
        quantite: q, quantiteRebut: Number(rebut) || 0, lotNumero: lot || undefined, dateDluo: dluo || undefined,
        consommations: composants.map(c => ({ composantId: c.id, quantite: saisie[c.id] !== undefined && saisie[c.id] !== '' ? Number(saisie[c.id]) : proposees[c.id] })),
        reliquat: reste > 0 && reliquat, confirmerEcart,
      });
      onFait(r);
    } catch (e: any) {
      if (e?.response?.status === 409 && e.response.data?.ecarts) setEcarts(e.response.data.ecarts);
      else alert(messageErreur(e) + (e?.response?.data?.ecarts ? '\n' + e.response.data.ecarts.map((x: any) => `${x.article} : prévu ${x.prevu}, saisi ${x.reel}`).join('\n') : ''));
    }
  };

  return (
    <Modal title={`Produire — ${of.reference}`} onClose={onClose} width="900px">
      <div style={styles.grille('1fr 1fr 1.4fr 1fr')}>
        <FormField label={`Quantité produite (sur ${fmtQte(prevue)})`} required><Input value={quantite} onChange={setQuantite} type="number" /></FormField>
        <FormField label="Dont rebut (info)"><Input value={rebut} onChange={setRebut} type="number" /></FormField>
        <FormField label="Lot fabriqué"><Input value={lot} onChange={setLot} /></FormField>
        <FormField label="DLUO"><Input value={dluo} onChange={setDluo} type="date" /></FormField>
      </div>
      {reste > 0 && q > 0 && (
        <label style={{ display: 'flex', gap: '8px', alignItems: 'center', color: '#FCD34D', fontSize: '0.85rem', marginBottom: '10px' }}>
          <input type="checkbox" checked={reliquat} onChange={e => setReliquat(e.target.checked)} />
          Créer un reliquat (nouvel OF confirmé) pour les {fmtQte(reste)} restants — sinon l'OF est clos sans reliquat
        </label>
      )}
      <div style={styles.titreSection}>Composants consommés</div>
      <Table data={composants} emptyText="Aucun composant"
        columns={[
          { key: 'a', header: 'Composant', render: (c: any) => <div><div style={styles.ref}>{c.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.82rem' }}>{c.article?.designation}</div></div> },
          { key: 'p', header: 'Prévu (prorata)', width: '130px', render: (c: any) => <span style={{ color: '#5A7A90' }}>{fmtQte(Number(c.qtePrevue) * ratio)}</span> },
          { key: 'd', header: 'Déjà consommé', width: '120px', render: (c: any) => <span style={{ color: '#5A7A90' }}>{fmtQte(c.qteConsommee)}</span> },
          { key: 'q', header: 'À consommer', width: '130px', render: (c: any) => (
            <Input value={saisie[c.id] ?? String(proposees[c.id] ?? 0)} type="number" onChange={v => setSaisie(s => ({ ...s, [c.id]: v }))} />) },
        ]} />
      <p style={styles.sous}>Les lots sont prélevés automatiquement sur le site {of.site?.code} (DLUO la plus proche, puis les plus anciens).</p>
      {sousProduits.length > 0 && <p style={styles.sous}>Sous-produits entrés au prorata : {sousProduits.map((s: any) => `${s.article?.reference} × ${fmtQte(Number(s.qtePrevue) * ratio)}`).join(', ')}.</p>}

      {ecarts && (
        <div style={{ background: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.3)', borderRadius: '8px', padding: '10px 12px', margin: '10px 0', color: '#FCD34D', fontSize: '0.85rem' }}>
          <b>Écarts avec la nomenclature :</b>
          {ecarts.map(e => <div key={e.article}>{e.article} — prévu {fmtQte(e.prevu)}, consommé {fmtQte(e.reel)}</div>)}
        </div>
      )}
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        {ecarts
          ? <Button disabled={produire.isPending} onClick={() => envoyer(true)}>Confirmer malgré les écarts</Button>
          : <Button disabled={!(q > 0) || produire.isPending} onClick={() => envoyer(false)}>✓ Valider la production</Button>}
      </div>
    </Modal>
  );
}

function Rebut({ of, composants, onClose }: { of: any; composants: any[]; onClose: () => void }) {
  const [f, setF] = useState({ articleId: of.articleId, quantite: '1', motif: '' });
  const rebut = useActionMrp((d: any) => api.post(`/ordres-fabrication/${of.id}/rebut`, d));
  const options = [{ value: of.articleId, label: `${of.article?.reference} (produit)` }, ...composants.map(c => ({ value: c.articleId, label: `${c.article?.reference} — ${c.article?.designation}` }))];
  return (
    <Modal title="Mettre au rebut" onClose={onClose} width="520px">
      <FormField label="Article"><Select value={f.articleId} onChange={v => setF(x => ({ ...x, articleId: v }))} options={options} /></FormField>
      <div style={styles.grille('1fr 2fr')}>
        <FormField label="Quantité"><Input value={f.quantite} onChange={v => setF(x => ({ ...x, quantite: v }))} type="number" /></FormField>
        <FormField label="Motif"><Input value={f.motif} onChange={v => setF(x => ({ ...x, motif: v }))} placeholder="Pièce abîmée, erreur de réglage…" /></FormField>
      </div>
      <p style={styles.sous}>Sortie de stock du site {of.site?.code}, valorisée au coût moyen.</p>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button variant="danger" disabled={!(Number(f.quantite) > 0) || rebut.isPending} onClick={async () => {
          try { await rebut.mutateAsync({ articleId: f.articleId, quantite: Number(f.quantite), motif: f.motif || undefined }); onClose(); } catch (e) { alert(messageErreur(e)); }
        }}>Mettre au rebut</Button>
      </div>
    </Modal>
  );
}
