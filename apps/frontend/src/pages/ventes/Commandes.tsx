import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCommandes, useCommande, useALivrer, useActionVente, useParametresSociete, messageErreur, api } from '../../hooks/useVentes';
import { useClients, useSites } from '../../hooks/useReferentiels';
import { Table, Button, Modal, Select, FormField, Input, KpiCard, SearchInput } from '../../components/ui';
import {
  fmtEur, fmtQte, fmtDate, STATUT_COMMANDE, STATUT_BL, STATUT_FACTURE, StatutBadge, styles, Totaux, AjoutLigne, Champ, imprimerDocument,
} from './commun';

// ═══════════════════════════════════════════════════════════════════════════
// Commandes clients : saisie avec prix des tarifs, livraisons partielles,
// facturation, suivi des reliquats
// ═══════════════════════════════════════════════════════════════════════════

const FIGEES = ['EXPEDIEE', 'LIVREE', 'FACTUREE', 'CLOSE', 'ANNULEE'];

export default function CommandesPage() {
  const [sp, setSp] = useSearchParams();
  const [statut, setStatut] = useState('');
  const [recherche, setRecherche] = useState('');
  const [enCours, setEnCours] = useState('true');
  const { data, isLoading } = useCommandes({ statut, recherche, enCours: statut ? undefined : enCours });
  const { data: clients } = useClients({ actif: 'true' });
  const { data: sites } = useSites();
  const [ouvert, setOuvert] = useState<string | null>(sp.get('id'));
  const [nouveau, setNouveau] = useState(false);
  const vide = { clientId: '', refClient: '', siteId: '', dateLivraisonPrev: '', adresseLivraison: '', notes: '' };
  const [form, setForm] = useState(vide);
  const creer = useActionVente((d: any) => api.post('/commandes-clients', d).then(r => r.data));

  useEffect(() => { setOuvert(sp.get('id')); }, [sp]);
  const ouvrir = (id: string | null) => { setOuvert(id); setSp(id ? { id } : {}); };

  const liste: any[] = data?.data || [];
  const aujourdhuiIso = new Date().toISOString().slice(0, 10);
  const enRetard = liste.filter(c => c.dateLivraisonPrev && String(c.dateLivraisonPrev) < aujourdhuiIso && !FIGEES.includes(c.statut));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Commandes clients</h1>
          <p className="page-subtitle">Carnet de commandes : livraisons partielles, reliquats et facturation</p>
        </div>
        <Button onClick={() => { setForm(vide); setNouveau(true); }}>+ Nouvelle commande</Button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="Commandes affichées" value={liste.length} variant="info" icon="📋" />
        <KpiCard label="Montant HT" value={fmtEur(liste.reduce((s, c) => s + Number(c.montantHt), 0), 0)} variant="accent" icon="💶" />
        <KpiCard label="Livraison en retard" value={enRetard.length} variant={enRetard.length ? 'danger' : 'success'} icon="⏰" />
        <KpiCard label="À livrer en partie" value={liste.filter(c => c.statut === 'PARTIELLEMENT_EXPEDIEE').length} variant="warning" icon="📦" />
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 260px' }}><SearchInput value={recherche} onChange={setRecherche} placeholder="N° commande, client, référence client…" /></div>
        <Select value={statut} onChange={setStatut} placeholder="Tous les statuts"
          options={Object.entries(STATUT_COMMANDE).map(([value, s]) => ({ value, label: s.label }))} />
        {!statut && <Select value={enCours} onChange={setEnCours} options={[{ value: 'true', label: 'En cours seulement' }, { value: '', label: 'Toutes' }]} />}
      </div>

      <Table loading={isLoading} data={liste} emptyText="Aucune commande" onRowClick={(r: any) => ouvrir(r.id)}
        columns={[
          { key: 'reference', header: 'N°', width: '140px', render: (r: any) => <span style={styles.ref}>{r.reference}</span> },
          { key: 'client', header: 'Client', render: (r: any) => (
            <div><div style={{ color: '#C4DCF0' }}>{r.client?.raisonSociale}</div>{r.refClient && <div style={styles.sous}>Réf. {r.refClient}</div>}</div>) },
          { key: 'date', header: 'Date', width: '100px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateCommande)}</span> },
          { key: 'livr', header: 'Livraison prévue', width: '130px', render: (r: any) => (
            <span style={{ color: enRetard.includes(r) ? '#FCA5A5' : '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateLivraisonPrev)}</span>) },
          { key: 'ht', header: 'Montant HT', width: '130px', render: (r: any) => <span style={{ color: '#C4DCF0', fontWeight: 600 }}>{fmtEur(r.montantHt)}</span> },
          { key: 'statut', header: 'Statut', width: '170px', render: (r: any) => <StatutBadge statut={r.statut} table={STATUT_COMMANDE} /> },
        ]}
      />

      {nouveau && (
        <Modal title="Nouvelle commande client" onClose={() => setNouveau(false)} width="600px">
          <FormField label="Client" required>
            <Select value={form.clientId} onChange={v => setForm(f => ({ ...f, clientId: v }))}
              options={(clients || []).map((c: any) => ({ value: c.id, label: `${c.code} — ${c.raisonSociale}` }))} placeholder="Sélectionner…" />
          </FormField>
          <div style={styles.grille('1fr 1fr')}>
            <FormField label="Référence client (n° de commande)"><Input value={form.refClient} onChange={v => setForm(f => ({ ...f, refClient: v }))} /></FormField>
            <FormField label="Livraison prévue"><Input value={form.dateLivraisonPrev} onChange={v => setForm(f => ({ ...f, dateLivraisonPrev: v }))} type="date" /></FormField>
          </div>
          <FormField label="Site d'expédition">
            <Select value={form.siteId} onChange={v => setForm(f => ({ ...f, siteId: v }))}
              options={(sites || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.nom}` }))} placeholder="Sélectionner…" />
          </FormField>
          <FormField label="Adresse de livraison"><Input value={form.adresseLivraison} onChange={v => setForm(f => ({ ...f, adresseLivraison: v }))} placeholder="Si différente de l'adresse du client" /></FormField>
          <FormField label="Notes"><Input value={form.notes} onChange={v => setForm(f => ({ ...f, notes: v }))} /></FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
            <Button variant="ghost" onClick={() => setNouveau(false)}>Annuler</Button>
            <Button disabled={!form.clientId || creer.isPending} onClick={async () => {
              try {
                const c = await creer.mutateAsync(Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '')));
                setNouveau(false); ouvrir(c.id);
              } catch (e) { alert(messageErreur(e)); }
            }}>Créer et saisir les lignes</Button>
          </div>
        </Modal>
      )}

      {ouvert && <DetailCommande id={ouvert} onClose={() => ouvrir(null)} />}
    </div>
  );
}

function DetailCommande({ id, onClose }: { id: string; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: c, isLoading } = useCommande(id);
  const { data: societe } = useParametresSociete();
  const { data: sites } = useSites();
  const action = useActionVente((f: () => Promise<any>) => f());
  const [livrer, setLivrer] = useState(false);

  if (isLoading || !c) return <Modal title="Commande" onClose={onClose} width="1050px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const modifiable = !FIGEES.includes(c.statut);
  const resteALivrer = c.lignes.some((l: any) => l.resteALivrer > 0);
  const executer = async (f: () => Promise<any>, apres?: (r: any) => void) => {
    try { const r = await action.mutateAsync(f); apres?.(r); } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <Modal title={`Commande ${c.reference}`} onClose={onClose} width="1050px">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
        <div style={styles.grille('repeat(5, minmax(110px, auto))')}>
          <Champ label="Client">{c.client?.raisonSociale}</Champ>
          <Champ label="Date">{fmtDate(c.dateCommande)}</Champ>
          <Champ label="Livraison prévue">{fmtDate(c.dateLivraisonPrev)}</Champ>
          <Champ label="Site d'expédition">
            {modifiable
              ? <Select value={c.siteId || ''} onChange={v => executer(() => api.put(`/commandes-clients/${id}`, { siteId: v }))}
                  options={(sites || []).map((s: any) => ({ value: s.id, label: s.code }))} placeholder="À choisir" />
              : c.site?.code || '—'}
          </Champ>
          <Champ label="Statut"><StatutBadge statut={c.statut} table={STATUT_COMMANDE} /></Champ>
        </div>
        <Button variant="secondary" size="sm" onClick={() => imprimerDocument('COMMANDE', { ...c, lignes: c.lignes.map((l: any) => ({ ...l, quantite: l.quantiteCommandee })) }, societe)}>🖨 Confirmation</Button>
      </div>
      {(c.refClient || c.devis) && (
        <div style={{ ...styles.sous, marginTop: '8px' }}>
          {c.refClient && <>Référence client : {c.refClient}</>}
          {c.devis && <> · Devis d'origine : <span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => navigate(`/ventes/devis?id=${c.devis.id}`)}>{c.devis.reference}</span></>}
        </div>
      )}

      <div style={styles.titreSection}>Lignes</div>
      <Table data={c.lignes} emptyText="Aucune ligne"
        columns={[
          { key: 'a', header: 'Article', render: (l: any) => <div><div style={styles.ref}>{l.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.article?.designation}</div></div> },
          { key: 'q', header: 'Commandé', width: '90px', render: (l: any) => fmtQte(l.quantiteCommandee) },
          { key: 'liv', header: 'Livré / préparé', width: '120px', render: (l: any) => (
            <span style={{ color: l.resteALivrer === 0 ? '#4ADE80' : l.quantitePreparee > 0 ? '#FCD34D' : '#5A7A90' }}>
              {fmtQte(l.quantiteExpedieeReelle)} / {fmtQte(l.quantitePreparee)}
            </span>) },
          { key: 'fac', header: 'Facturé', width: '80px', render: (l: any) => fmtQte(l.quantiteFacturee) },
          { key: 'pu', header: 'P.U. HT', width: '100px', render: (l: any) => fmtEur(l.prixUnitaire) },
          { key: 'r', header: 'Remise', width: '70px', render: (l: any) => Number(l.remisePct) ? `${Number(l.remisePct)} %` : '—' },
          { key: 'ht', header: 'Total HT', width: '110px', render: (l: any) => <b style={{ color: '#C4DCF0' }}>{fmtEur(l.montantHt)}</b> },
          { key: 'x', header: '', width: '50px', render: (l: any) => modifiable && l.quantitePreparee === 0 && (
            <Button size="sm" variant="ghost" onClick={() => executer(() => api.delete(`/commandes-clients/${id}/lignes/${l.id}`))}>✕</Button>) },
        ]}
      />
      {modifiable && (
        <div style={{ marginTop: '10px' }}>
          <AjoutLigne clientId={c.clientId} enCours={action.isPending}
            onAjouter={l => executer(() => api.post(`/commandes-clients/${id}/lignes`, { articleId: l.articleId, quantiteCommandee: l.quantite, prixUnitaire: l.prixUnitaire, remisePct: l.remisePct, tauxTva: l.tauxTva }))} />
        </div>
      )}
      <Totaux doc={c} />

      {(c.bonsLivraison.length > 0 || c.factures.length > 0) && (
        <div style={styles.grille('1fr 1fr')}>
          <div>
            <div style={styles.titreSection}>Livraisons</div>
            {c.bonsLivraison.length === 0 && <div style={styles.sous}>Aucune</div>}
            {c.bonsLivraison.map((b: any) => (
              <div key={b.id} onClick={() => navigate(`/ventes/livraisons?id=${b.id}`)}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.06)', cursor: 'pointer' }}>
                <span style={styles.ref}>{b.reference}</span>
                <span style={styles.sous}>{fmtDate(b.dateExpedition)}</span>
                <StatutBadge statut={b.statut} table={STATUT_BL} />
              </div>
            ))}
          </div>
          <div>
            <div style={styles.titreSection}>Factures et avoirs</div>
            {c.factures.length === 0 && <div style={styles.sous}>Aucune</div>}
            {c.factures.map((f: any) => (
              <div key={f.id} onClick={() => navigate(`/ventes/factures?id=${f.id}`)}
                style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.06)', cursor: 'pointer', gap: '8px' }}>
                <span style={styles.ref}>{f.reference || (f.type === 'AVOIR' ? 'Avoir brouillon' : 'Brouillon')}</span>
                <span style={{ color: f.type === 'AVOIR' ? '#FCA5A5' : '#C4DCF0', fontSize: '0.82rem' }}>{f.type === 'AVOIR' ? '−' : ''}{fmtEur(f.montant_ttc)}</span>
                <StatutBadge statut={f.statut} table={STATUT_FACTURE} />
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', marginTop: '20px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          {['RECUE'].includes(c.statut) && c.lignes.length > 0 && <Button variant="secondary" onClick={() => executer(() => api.put(`/commandes-clients/${id}/statut/VALIDEE`))}>✓ Valider</Button>}
          {!['CLOSE', 'ANNULEE'].includes(c.statut) && c.bonsLivraison.length === 0 && (
            <Button variant="danger" onClick={() => confirm('Annuler cette commande ?') && executer(() => api.put(`/commandes-clients/${id}/statut/ANNULEE`))}>Annuler la commande</Button>
          )}
          {['LIVREE', 'FACTUREE', 'PARTIELLEMENT_EXPEDIEE', 'EXPEDIEE'].includes(c.statut) && (
            <Button variant="ghost" onClick={() => confirm('Clôturer la commande ? Les reliquats ne seront plus livrés.') && executer(() => api.put(`/commandes-clients/${id}/statut/CLOSE`))}>Clôturer</Button>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {c.lignes.length > 0 && !['ANNULEE', 'FACTUREE', 'CLOSE'].includes(c.statut) && (
            <Button variant="ghost" onClick={() => {
              const pct = prompt('Facturer sans livraison : pourcentage de la commande (100 = tout le reste, 30 = acompte de 30 %)', '100');
              if (pct) executer(() => api.post('/factures/depuis-commande', { commandeId: id, pourcentage: Number(pct) }).then(r => r.data), r => navigate(`/ventes/factures?id=${r.id}`));
            }}>Facturer / acompte</Button>
          )}
          {resteALivrer && !['ANNULEE', 'CLOSE'].includes(c.statut) && <Button onClick={() => setLivrer(true)} disabled={!c.lignes.length}>📦 Préparer une livraison</Button>}
        </div>
      </div>

      {livrer && <PreparerLivraison commande={c} onClose={() => setLivrer(false)} onCree={(bl) => { setLivrer(false); navigate(`/ventes/livraisons?id=${bl.id}`); }} />}
    </Modal>
  );
}

/** BL depuis la commande : reliquats, choix du lot (stock par lot du site), quantités modifiables */
function PreparerLivraison({ commande, onClose, onCree }: { commande: any; onClose: () => void; onCree: (bl: any) => void }) {
  const { data: sites } = useSites();
  const [siteId, setSiteId] = useState<string>(commande.siteId || '');
  const { data, isLoading } = useALivrer(commande.id, siteId || undefined);
  const [saisie, setSaisie] = useState<Record<string, { quantite: string; lotId: string }>>({});
  const [entete, setEntete] = useState({ transporteur: '', numeroTracking: '', nbColis: '1', poidsTotalKg: '' });
  const creer = useActionVente((d: any) => api.post('/bons-livraison', d).then(r => r.data));

  // Proposition : reste à livrer plafonné au stock, premier lot disponible (DLUO la plus proche)
  useEffect(() => {
    if (!data) return;
    const init: Record<string, { quantite: string; lotId: string }> = {};
    for (const l of data.lignes) {
      const lot = l.stock.find((s: any) => s.lotId) || l.stock[0];
      const dispo = l.article.gestionParLot ? (lot?.disponible ?? 0) : l.stockTotal;
      init[l.ligneCommandeId] = { quantite: String(Math.max(0, Math.min(l.reste, dispo))), lotId: lot?.lotId || '' };
    }
    setSaisie(init);
  }, [data]);

  const lignes: any[] = data?.lignes || [];
  const aEnvoyer = lignes
    .map(l => ({ l, s: saisie[l.ligneCommandeId] }))
    .filter(({ s }) => s && Number(s.quantite) > 0);

  const valider = async () => {
    try {
      const bl = await creer.mutateAsync({
        commandeId: commande.id, siteId: siteId || undefined,
        transporteur: entete.transporteur || undefined, numeroTracking: entete.numeroTracking || undefined,
        nbColis: Number(entete.nbColis) || 1, poidsTotalKg: entete.poidsTotalKg ? Number(entete.poidsTotalKg) : undefined,
        lignes: aEnvoyer.map(({ l, s }) => ({ ligneCommandeId: l.ligneCommandeId, quantite: Number(s.quantite), ...(s.lotId ? { lotId: s.lotId } : {}) })),
      });
      onCree(bl);
    } catch (e) { alert(messageErreur(e)); }
  };

  return (
    <Modal title={`Préparer une livraison — ${commande.reference}`} onClose={onClose} width="980px">
      <div style={styles.grille('1.3fr 1fr 1fr 0.6fr 0.7fr')}>
        <FormField label="Site d'expédition" required>
          <Select value={siteId} onChange={setSiteId} options={(sites || []).map((s: any) => ({ value: s.id, label: `${s.code} — ${s.nom}` }))} placeholder="Choisir…" />
        </FormField>
        <FormField label="Transporteur"><Input value={entete.transporteur} onChange={v => setEntete(e => ({ ...e, transporteur: v }))} placeholder="DHL, Geodis…" /></FormField>
        <FormField label="N° de suivi"><Input value={entete.numeroTracking} onChange={v => setEntete(e => ({ ...e, numeroTracking: v }))} /></FormField>
        <FormField label="Colis"><Input value={entete.nbColis} onChange={v => setEntete(e => ({ ...e, nbColis: v }))} type="number" /></FormField>
        <FormField label="Poids (kg)"><Input value={entete.poidsTotalKg} onChange={v => setEntete(e => ({ ...e, poidsTotalKg: v }))} type="number" /></FormField>
      </div>
      {!siteId && <div style={styles.info}>Choisissez le site d'où part la marchandise pour voir le stock disponible.</div>}

      <Table loading={isLoading} data={lignes.map(l => ({ ...l, id: l.ligneCommandeId }))} emptyText="Tout est déjà livré"
        columns={[
          { key: 'a', header: 'Article', render: (l: any) => <div><div style={styles.ref}>{l.article.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.article.designation}</div></div> },
          { key: 'r', header: 'Reste', width: '80px', render: (l: any) => fmtQte(l.reste) },
          { key: 's', header: 'Stock site', width: '90px', render: (l: any) => (
            <span style={{ color: l.stockTotal >= l.reste ? '#4ADE80' : l.stockTotal > 0 ? '#FCD34D' : '#FCA5A5' }}>{fmtQte(l.stockTotal)}</span>) },
          { key: 'lot', header: 'Lot', width: '220px', render: (l: any) => {
            const lots = l.stock.filter((s: any) => s.lotId);
            if (!lots.length) return <span style={styles.sous}>{l.article.gestionParLot ? 'Aucun lot en stock' : 'Sans lot'}</span>;
            return <Select value={saisie[l.ligneCommandeId]?.lotId || ''} onChange={v => setSaisie(x => ({ ...x, [l.ligneCommandeId]: { ...x[l.ligneCommandeId], lotId: v } }))}
              options={lots.map((s: any) => ({ value: s.lotId, label: `${s.lot} (${fmtQte(s.disponible)}${s.dateDluo ? ` · DLUO ${fmtDate(s.dateDluo)}` : ''})` }))}
              placeholder={l.article.gestionParLot ? 'Choisir…' : 'Sans lot'} />;
          } },
          { key: 'q', header: 'À livrer', width: '110px', render: (l: any) => (
            <Input value={saisie[l.ligneCommandeId]?.quantite ?? ''} type="number"
              onChange={v => setSaisie(x => ({ ...x, [l.ligneCommandeId]: { ...x[l.ligneCommandeId], quantite: v } }))} />) },
        ]}
      />
      <p style={styles.sous}>La sortie de stock est enregistrée à la préparation. Une ligne à 0 n'est pas livrée (reliquat conservé).</p>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '12px' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button disabled={!siteId || !aEnvoyer.length || creer.isPending} onClick={valider}>Créer le bon de livraison ({aEnvoyer.length} ligne{aEnvoyer.length > 1 ? 's' : ''})</Button>
      </div>
    </Modal>
  );
}
