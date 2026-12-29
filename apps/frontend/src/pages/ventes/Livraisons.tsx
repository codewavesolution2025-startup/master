import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLivraisons, useLivraison, useActionVente, useParametresSociete, messageErreur, api } from '../../hooks/useVentes';
import { Table, Button, Modal, Select, KpiCard, Input, FormField } from '../../components/ui';
import { fmtQte, fmtDate, STATUT_BL, STATUT_FACTURE, StatutBadge, styles, Champ, imprimerDocument } from './commun';

// ═══════════════════════════════════════════════════════════════════════════
// Bons de livraison : préparation (sortie de stock), expédition, livraison,
// impression, facturation
// ═══════════════════════════════════════════════════════════════════════════

export default function LivraisonsPage() {
  const navigate = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [statut, setStatut] = useState('');
  const { data, isLoading } = useLivraisons({ statut });
  const [ouvert, setOuvert] = useState<string | null>(sp.get('id'));
  useEffect(() => { setOuvert(sp.get('id')); }, [sp]);
  const ouvrir = (id: string | null) => { setOuvert(id); setSp(id ? { id } : {}); };

  const liste: any[] = data || [];
  const nb = (s: string) => liste.filter(b => b.statut === s).length;
  const aFacturer = liste.filter(b => b.statut !== 'PREPARE' && !b.facture && b.lignes?.length);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Livraisons</h1>
          <p className="page-subtitle">Bons de livraison — se créent depuis une commande (bouton « Préparer une livraison »)</p>
        </div>
        <Button variant="secondary" onClick={() => navigate('/ventes/commandes')}>Aller aux commandes</Button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="En préparation" value={nb('PREPARE')} variant={nb('PREPARE') ? 'warning' : 'neutral'} icon="📦" />
        <KpiCard label="Expédiés" value={nb('EXPEDIE')} variant="info" icon="🚚" />
        <KpiCard label="Livrés" value={nb('LIVRE')} variant="success" icon="✅" />
        <KpiCard label="À facturer" value={aFacturer.length} variant={aFacturer.length ? 'accent' : 'neutral'} icon="🧾" />
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px' }}>
        <Select value={statut} onChange={setStatut} placeholder="Tous les statuts" options={Object.entries(STATUT_BL).map(([value, s]) => ({ value, label: s.label }))} />
      </div>

      <Table loading={isLoading} data={liste} emptyText="Aucun bon de livraison" onRowClick={(r: any) => ouvrir(r.id)}
        columns={[
          { key: 'reference', header: 'N°', width: '140px', render: (r: any) => <span style={styles.ref}>{r.reference}</span> },
          { key: 'client', header: 'Client / commande', render: (r: any) => (
            <div><div style={{ color: '#C4DCF0' }}>{r.commande?.client?.raisonSociale}</div><div style={styles.sous}>{r.commande?.reference}</div></div>) },
          { key: 'lignes', header: 'Articles', width: '90px', render: (r: any) => <span style={{ color: '#5A7A90' }}>{r.lignes?.length || 0} ligne{r.lignes?.length > 1 ? 's' : ''}</span> },
          { key: 'transp', header: 'Transport', width: '170px', render: (r: any) => (
            <div><div style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{r.transporteur || '—'}</div>{r.numeroTracking && <div style={styles.sous}>{r.numeroTracking}</div>}</div>) },
          { key: 'date', header: 'Expédié le', width: '100px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{r.statut === 'PREPARE' ? '—' : fmtDate(r.dateExpedition)}</span> },
          { key: 'statut', header: 'Statut', width: '130px', render: (r: any) => <StatutBadge statut={r.statut} table={STATUT_BL} /> },
          { key: 'fac', header: 'Facturé', width: '80px', render: (r: any) => r.facture ? <span style={{ color: '#4ADE80' }}>✓</span> : <span style={{ color: '#2D4A5E' }}>—</span> },
        ]}
      />

      {ouvert && <DetailLivraison id={ouvert} onClose={() => ouvrir(null)} />}
    </div>
  );
}

function DetailLivraison({ id, onClose }: { id: string; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: b, isLoading } = useLivraison(id);
  const { data: societe } = useParametresSociete();
  const action = useActionVente((f: () => Promise<any>) => f());
  const [transport, setTransport] = useState<null | { transporteur: string; numeroTracking: string; nbColis: string }>(null);

  if (isLoading || !b) return <Modal title="Bon de livraison" onClose={onClose} width="900px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const executer = async (f: () => Promise<any>, apres?: (r: any) => void) => {
    try { const r = await action.mutateAsync(f); apres?.(r); } catch (e) { alert(messageErreur(e)); }
  };
  const facturable = b.statut !== 'PREPARE' && b.lignes.length > 0 && b.factures.length === 0;

  return (
    <Modal title={`Bon de livraison ${b.reference}`} onClose={onClose} width="900px">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
        <div style={styles.grille('repeat(5, minmax(110px, auto))')}>
          <Champ label="Client">{b.commande?.client?.raisonSociale}</Champ>
          <Champ label="Commande"><span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => navigate(`/ventes/commandes?id=${b.commandeId}`)}>{b.commande?.reference}</span></Champ>
          <Champ label="Site">{b.commande?.site?.code || '—'}</Champ>
          <Champ label="Transport">{b.transporteur || '—'}{b.numeroTracking ? ` · ${b.numeroTracking}` : ''} · {b.nbColis} colis</Champ>
          <Champ label="Statut"><StatutBadge statut={b.statut} table={STATUT_BL} /></Champ>
        </div>
        <Button variant="secondary" size="sm" onClick={() => imprimerDocument('BL', b, societe)}>🖨 Imprimer le BL</Button>
      </div>

      <div style={styles.titreSection}>Articles</div>
      <Table data={b.lignes} emptyText="BL vide"
        columns={[
          { key: 'a', header: 'Article', render: (l: any) => <div><div style={styles.ref}>{l.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.article?.designation}</div></div> },
          { key: 'lot', header: 'Lot', width: '160px', render: (l: any) => <span style={{ color: '#5A7A90', fontFamily: 'monospace', fontSize: '0.8rem' }}>{l.lot?.numero || '—'}</span> },
          { key: 'q', header: 'Quantité', width: '100px', render: (l: any) => <b style={{ color: '#C4DCF0' }}>{fmtQte(l.quantite)}</b> },
          { key: 'x', header: '', width: '60px', render: (l: any) => b.statut === 'PREPARE' && (
            <Button size="sm" variant="ghost" onClick={() => confirm('Retirer cette ligne ? Le stock est remis sur le site.') && executer(() => api.delete(`/bons-livraison/${id}/lignes/${l.id}`))}>✕</Button>) },
        ]}
      />

      {b.factures.length > 0 && (
        <div style={{ marginTop: '12px', display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={styles.sous}>Facturé sur :</span>
          {b.factures.map((f: any) => (
            <span key={f.id} style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', cursor: 'pointer' }} onClick={() => navigate(`/ventes/factures?id=${f.id}`)}>
              <span style={styles.ref}>{f.reference || 'brouillon'}</span><StatutBadge statut={f.statut} table={STATUT_FACTURE} />
            </span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '20px', flexWrap: 'wrap' }}>
        {b.statut !== 'LIVRE' && <Button variant="ghost" onClick={() => setTransport({ transporteur: b.transporteur || '', numeroTracking: b.numeroTracking || '', nbColis: String(b.nbColis || 1) })}>Transport</Button>}
        {b.statut === 'PREPARE' && <Button disabled={!b.lignes.length} onClick={() => executer(() => api.put(`/bons-livraison/${id}/expedier`))}>🚚 Expédier</Button>}
        {b.statut === 'EXPEDIE' && <Button variant="secondary" onClick={() => executer(() => api.put(`/bons-livraison/${id}/livrer`, {}))}>✓ Livraison confirmée</Button>}
        {facturable && <Button onClick={() => executer(() => api.post('/factures/depuis-bl', { blIds: [id] }).then(r => r.data), f => navigate(`/ventes/factures?id=${f.id}`))}>🧾 Facturer</Button>}
      </div>

      {transport && (
        <Modal title="Transport" onClose={() => setTransport(null)} width="460px">
          <FormField label="Transporteur"><Input value={transport.transporteur} onChange={v => setTransport(t => t && ({ ...t, transporteur: v }))} /></FormField>
          <FormField label="N° de suivi"><Input value={transport.numeroTracking} onChange={v => setTransport(t => t && ({ ...t, numeroTracking: v }))} /></FormField>
          <FormField label="Nombre de colis"><Input value={transport.nbColis} onChange={v => setTransport(t => t && ({ ...t, nbColis: v }))} type="number" /></FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setTransport(null)}>Annuler</Button>
            <Button onClick={() => executer(() => api.put(`/bons-livraison/${id}`, {
              transporteur: transport.transporteur || undefined, numeroTracking: transport.numeroTracking || undefined, nbColis: Number(transport.nbColis) || 1,
            }), () => setTransport(null))}>Enregistrer</Button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
