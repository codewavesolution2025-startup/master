import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDevisListe, useDevis, useActionVente, useParametresSociete, messageErreur, api } from '../../hooks/useVentes';
import { useClients, useSites } from '../../hooks/useReferentiels';
import { Table, Button, Modal, Select, FormField, Input, KpiCard, SearchInput } from '../../components/ui';
import {
  fmtEur, fmtQte, fmtDate, STATUT_DEVIS, StatutBadge, styles, Totaux, AjoutLigne, Champ, imprimerDocument,
} from './commun';

// ═══════════════════════════════════════════════════════════════════════════
// Devis : brouillon → envoyé → accepté / refusé / expiré → transformé en commande
// ═══════════════════════════════════════════════════════════════════════════

export default function DevisPage() {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [statut, setStatut] = useState('');
  const [recherche, setRecherche] = useState('');
  const { data: liste, isLoading } = useDevisListe({ statut, recherche });
  const { data: clients } = useClients({ actif: 'true' });
  const [ouvert, setOuvert] = useState<string | null>(sp.get('id'));
  const [nouveau, setNouveau] = useState(false);
  const [form, setForm] = useState({ clientId: '', refClient: '', dateValidite: '', conditions: '' });

  const creer = useActionVente((d: any) => api.post('/devis', d).then(r => r.data));
  const devis: any[] = liste || [];
  const clientOptions = (clients || []).map((c: any) => ({ value: c.id, label: `${c.code} — ${c.raisonSociale}` }));

  const ouvrir = (id: string | null) => { setOuvert(id); if (id) setSp({ id }); else setSp({}); };
  const enAttente = devis.filter(d => d.statut === 'ENVOYE');
  const aRelancer = enAttente.filter(d => d.dateValidite && (new Date(`${d.dateValidite}T12:00:00`).getTime() - Date.now()) < 7 * 86_400_000);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Devis</h1>
          <p className="page-subtitle">Offres commerciales — un devis accepté se transforme en commande en un clic</p>
        </div>
        <Button onClick={() => { setForm({ clientId: '', refClient: '', dateValidite: '', conditions: '' }); setNouveau(true); }}>+ Nouveau devis</Button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="En attente client" value={enAttente.length} variant="info" icon="✉️" />
        <KpiCard label="Montant en attente" value={fmtEur(enAttente.reduce((s, d) => s + Number(d.montantHt), 0), 0)} variant="accent" icon="💶" />
        <KpiCard label="À relancer (< 7 j)" value={aRelancer.length} variant={aRelancer.length ? 'warning' : 'neutral'} icon="⏰" />
        <KpiCard label="Brouillons" value={devis.filter(d => d.statut === 'BROUILLON').length} variant="neutral" icon="📝" />
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px' }}><SearchInput value={recherche} onChange={setRecherche} placeholder="N° devis, client, référence client…" /></div>
        <Select value={statut} onChange={setStatut} placeholder="Tous les statuts"
          options={Object.entries(STATUT_DEVIS).map(([value, s]) => ({ value, label: s.label }))} />
      </div>

      <Table loading={isLoading} data={devis} emptyText="Aucun devis" onRowClick={(r: any) => ouvrir(r.id)}
        columns={[
          { key: 'reference', header: 'N°', width: '140px', render: (r: any) => <span style={styles.ref}>{r.reference}</span> },
          { key: 'client', header: 'Client', render: (r: any) => (
            <div><div style={{ color: '#C4DCF0' }}>{r.client?.raisonSociale}</div>{r.refClient && <div style={styles.sous}>Réf. {r.refClient}</div>}</div>) },
          { key: 'date', header: 'Date', width: '100px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateDevis)}</span> },
          { key: 'validite', header: 'Validité', width: '100px', render: (r: any) => <span style={{ color: r.statut === 'ENVOYE' && aRelancer.includes(r) ? '#FCD34D' : '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateValidite)}</span> },
          { key: 'ht', header: 'Montant HT', width: '130px', render: (r: any) => <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{fmtEur(r.montantHt)}</span> },
          { key: 'statut', header: 'Statut', width: '120px', render: (r: any) => <StatutBadge statut={r.statut} table={STATUT_DEVIS} /> },
          { key: 'cmd', header: 'Commande', width: '140px', render: (r: any) => r.commande
            ? <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); navigate(`/ventes/commandes?id=${r.commande.id}`); }}>{r.commande.reference}</span>
            : <span style={{ color: '#2D4A5E' }}>—</span> },
        ]}
      />

      {nouveau && (
        <Modal title="Nouveau devis" onClose={() => setNouveau(false)} width="560px">
          <FormField label="Client" required><Select value={form.clientId} onChange={v => setForm(f => ({ ...f, clientId: v }))} options={clientOptions} placeholder="Sélectionner…" /></FormField>
          <div style={styles.grille('1fr 1fr')}>
            <FormField label="Référence client (RFQ)"><Input value={form.refClient} onChange={v => setForm(f => ({ ...f, refClient: v }))} /></FormField>
            <FormField label="Valable jusqu'au"><Input value={form.dateValidite} onChange={v => setForm(f => ({ ...f, dateValidite: v }))} type="date" /></FormField>
          </div>
          <FormField label="Conditions particulières"><Input value={form.conditions} onChange={v => setForm(f => ({ ...f, conditions: v }))} placeholder="Délai, port, paiement…" /></FormField>
          <p style={styles.sous}>Sans date, la validité par défaut des paramètres de facturation s'applique. Les lignes se saisissent ensuite.</p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
            <Button variant="ghost" onClick={() => setNouveau(false)}>Annuler</Button>
            <Button disabled={!form.clientId || creer.isPending} onClick={async () => {
              try {
                const d = await creer.mutateAsync({ clientId: form.clientId, refClient: form.refClient || undefined, dateValidite: form.dateValidite || undefined, conditions: form.conditions || undefined });
                setNouveau(false); ouvrir(d.id);
              } catch (e) { alert(messageErreur(e)); }
            }}>Créer et saisir les lignes</Button>
          </div>
        </Modal>
      )}

      {ouvert && <DetailDevis id={ouvert} onClose={() => ouvrir(null)} onOuvrir={ouvrir} />}
    </div>
  );
}

function DetailDevis({ id, onClose, onOuvrir }: { id: string; onClose: () => void; onOuvrir: (id: string) => void }) {
  const navigate = useNavigate();
  const { data: d, isLoading } = useDevis(id);
  const { data: societe } = useParametresSociete();
  const { data: sites } = useSites();
  const action = useActionVente((f: () => Promise<any>) => f());
  const [transfo, setTransfo] = useState<null | { siteId: string; dateLivraisonPrev: string }>(null);

  if (isLoading || !d) return <Modal title="Devis" onClose={onClose} width="1000px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const modifiable = ['BROUILLON', 'ENVOYE'].includes(d.statut);
  const executer = async (f: () => Promise<any>, apres?: (r: any) => void) => {
    try { const r = await action.mutateAsync(f); apres?.(r); } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <Modal title={`Devis ${d.reference}`} onClose={onClose} width="1000px">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
        <div style={styles.grille('repeat(4, minmax(120px, auto))')}>
          <Champ label="Client">{d.client?.raisonSociale}</Champ>
          <Champ label="Date">{fmtDate(d.dateDevis)}</Champ>
          <Champ label="Valable jusqu'au">{fmtDate(d.dateValidite)}</Champ>
          <Champ label="Statut"><StatutBadge statut={d.statut} table={STATUT_DEVIS} /></Champ>
        </div>
        <Button variant="secondary" size="sm" onClick={() => imprimerDocument('DEVIS', d, societe)}>🖨 Imprimer / PDF</Button>
      </div>
      {d.refClient && <div style={{ ...styles.sous, marginTop: '8px' }}>Référence client : {d.refClient}</div>}
      {d.motifRefus && <div style={{ color: '#FCA5A5', fontSize: '0.82rem', marginTop: '8px' }}>Motif du refus : {d.motifRefus}</div>}

      <div style={styles.titreSection}>Lignes</div>
      <Table data={d.lignes} emptyText="Aucune ligne — ajoutez des articles ci-dessous"
        columns={[
          { key: 'a', header: 'Article', render: (l: any) => <div><div style={styles.ref}>{l.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.designation}</div></div> },
          { key: 'q', header: 'Qté', width: '80px', render: (l: any) => fmtQte(l.quantite) },
          { key: 'pu', header: 'P.U. HT', width: '110px', render: (l: any) => fmtEur(l.prixUnitaire) },
          { key: 'r', header: 'Remise', width: '80px', render: (l: any) => Number(l.remisePct) ? `${Number(l.remisePct)} %` : '—' },
          { key: 't', header: 'TVA', width: '70px', render: (l: any) => `${Number(l.tauxTva)} %` },
          { key: 'ht', header: 'Total HT', width: '120px', render: (l: any) => <b style={{ color: '#C4DCF0' }}>{fmtEur(l.montantHt)}</b> },
          { key: 'x', header: '', width: '50px', render: (l: any) => modifiable && (
            <Button size="sm" variant="ghost" onClick={() => executer(() => api.delete(`/devis/${id}/lignes/${l.id}`))}>✕</Button>) },
        ]}
      />
      {modifiable && (
        <div style={{ marginTop: '10px' }}>
          <AjoutLigne clientId={d.clientId} enCours={action.isPending}
            onAjouter={l => executer(() => api.post(`/devis/${id}/lignes`, l))} />
        </div>
      )}
      <Totaux doc={d} />

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', marginTop: '20px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          {d.statut === 'BROUILLON' && <Button variant="danger" onClick={() => confirm('Supprimer ce devis brouillon ?') && executer(() => api.delete(`/devis/${id}`), onClose)}>Supprimer</Button>}
          <Button variant="ghost" onClick={() => executer(() => api.post(`/devis/${id}/dupliquer`).then(r => r.data), r => onOuvrir(r.id))}>Dupliquer</Button>
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {['BROUILLON', 'EXPIRE'].includes(d.statut) && (
            <Button variant="secondary" disabled={!d.lignes.length} onClick={() => executer(() => api.put(`/devis/${id}/envoyer`))}>
              {d.statut === 'EXPIRE' ? '↻ Renvoyer (prolonger)' : '✉ Marquer envoyé'}
            </Button>
          )}
          {['ENVOYE', 'BROUILLON', 'ACCEPTE', 'EXPIRE'].includes(d.statut) && (
            <Button variant="ghost" onClick={() => {
              const motif = prompt('Motif du refus (prix, délai, concurrent…)', '');
              if (motif !== null) executer(() => api.put(`/devis/${id}/refuser`, { motif: motif || undefined }));
            }}>Refusé</Button>
          )}
          {['ENVOYE', 'BROUILLON', 'ACCEPTE'].includes(d.statut) && (
            <Button disabled={!d.lignes.length} onClick={() => setTransfo({ siteId: '', dateLivraisonPrev: '' })}>✓ Accepté → créer la commande</Button>
          )}
          {d.commande && <Button onClick={() => navigate(`/ventes/commandes?id=${d.commande.id}`)}>Voir la commande {d.commande.reference}</Button>}
        </div>
      </div>

      {transfo && (
        <Modal title="Transformer en commande" onClose={() => setTransfo(null)} width="480px">
          <FormField label="Site d'expédition">
            <Select value={transfo.siteId} onChange={v => setTransfo(t => t && ({ ...t, siteId: v }))}
              options={(sites || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.nom}` }))} placeholder="À choisir plus tard" />
          </FormField>
          <FormField label="Livraison prévue"><Input value={transfo.dateLivraisonPrev} onChange={v => setTransfo(t => t && ({ ...t, dateLivraisonPrev: v }))} type="date" /></FormField>
          <p style={styles.sous}>Les lignes, prix, remises et TVA du devis sont repris à l'identique.</p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
            <Button variant="ghost" onClick={() => setTransfo(null)}>Annuler</Button>
            <Button disabled={action.isPending} onClick={() => executer(
              () => api.post(`/devis/${id}/transformer`, { siteId: transfo.siteId || undefined, dateLivraisonPrev: transfo.dateLivraisonPrev || undefined }).then(r => r.data),
              r => { setTransfo(null); navigate(`/ventes/commandes?id=${r.commande.id}`); },
            )}>Créer la commande</Button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
