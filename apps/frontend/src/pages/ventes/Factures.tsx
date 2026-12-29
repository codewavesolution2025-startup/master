import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  useFactures, useFacture, useAFacturer, useActionVente, useParametresSociete, useModifierParametres, messageErreur, api,
} from '../../hooks/useVentes';
import { useClients } from '../../hooks/useReferentiels';
import { Table, Button, Modal, Select, FormField, Input, KpiCard, SearchInput } from '../../components/ui';
import {
  fmtEur, fmtQte, fmtDate, aujourdhui, STATUT_FACTURE, MODES_REGLEMENT, StatutBadge, styles, Totaux, AjoutLigne, Champ, imprimerDocument,
} from './commun';

// ═══════════════════════════════════════════════════════════════════════════
// Factures et avoirs : facturation des BL, brouillon → émission (numéro
// définitif), règlements, avoirs, relances, paramètres de facturation
// ═══════════════════════════════════════════════════════════════════════════

const ONGLETS = [
  { cle: 'a-regler', label: 'À régler', filtre: { statut: 'A_REGLER' } },
  { cle: 'retard', label: 'En retard', filtre: { enRetard: 'true' } },
  { cle: 'brouillons', label: 'Brouillons', filtre: { statut: 'BROUILLON' } },
  { cle: 'toutes', label: 'Toutes', filtre: {} },
  { cle: 'a-facturer', label: 'À facturer', filtre: null },
] as const;

export default function FacturesPage() {
  const [sp, setSp] = useSearchParams();
  const [onglet, setOnglet] = useState<string>(sp.get('onglet') || 'a-regler');
  const [recherche, setRecherche] = useState('');
  const [clientId, setClientId] = useState('');
  const def = ONGLETS.find(o => o.cle === onglet)!;
  const { data, isLoading } = useFactures(def.filtre ? { ...def.filtre, recherche, clientId } : { statut: '__aucun__' });
  const { data: toutes } = useFactures({ statut: 'A_REGLER' });
  const { data: aFact } = useAFacturer();
  const { data: clients } = useClients();
  const [ouvert, setOuvert] = useState<string | null>(sp.get('id'));
  const [nouvelle, setNouvelle] = useState(false);
  const [parametres, setParametres] = useState(false);
  useEffect(() => { setOuvert(sp.get('id')); }, [sp]);
  const ouvrir = (id: string | null) => { setOuvert(id); setSp(id ? { id } : {}); };

  const ouvertes: any[] = toutes || [];
  const encours = ouvertes.filter(f => f.type === 'FACTURE').reduce((s, f) => s + Number(f.resteARegler), 0);
  const retard = ouvertes.filter(f => f.joursRetard > 0);
  const liste: any[] = def.filtre ? (data || []) : [];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Factures</h1>
          <p className="page-subtitle">Facturation des livraisons, règlements, avoirs et relances</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <Button variant="ghost" onClick={() => setParametres(true)}>⚙ Paramètres de facturation</Button>
          <Button variant="secondary" onClick={() => setNouvelle(true)}>+ Facture libre</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="Encours clients TTC" value={fmtEur(encours, 0)} variant="info" icon="💶" />
        <KpiCard label="Dont échu" value={fmtEur(retard.reduce((s, f) => s + Number(f.resteARegler), 0), 0)} variant={retard.length ? 'danger' : 'success'} icon="⏰" />
        <KpiCard label="Factures en retard" value={retard.length} variant={retard.length ? 'danger' : 'success'} icon="⚠️" />
        <KpiCard label="BL à facturer" value={(aFact || []).length} variant={(aFact || []).length ? 'accent' : 'neutral'} icon="🧾" />
      </div>

      <div style={{ display: 'flex', gap: '6px', marginBottom: '14px', borderBottom: '1px solid rgba(79,195,247,0.1)', flexWrap: 'wrap' }}>
        {ONGLETS.map(o => (
          <button key={o.cle} onClick={() => setOnglet(o.cle)} style={{
            background: 'none', border: 'none', cursor: 'pointer', padding: '8px 14px', fontFamily: 'inherit', fontSize: '0.88rem', fontWeight: 600,
            color: onglet === o.cle ? '#4FC3F7' : '#5A7A90', borderBottom: `2px solid ${onglet === o.cle ? '#4FC3F7' : 'transparent'}`,
          }}>
            {o.label}
            {o.cle === 'a-facturer' && (aFact || []).length > 0 && <span style={{ marginLeft: '6px', color: '#A78BFA' }}>{(aFact || []).length}</span>}
            {o.cle === 'retard' && retard.length > 0 && <span style={{ marginLeft: '6px', color: '#FCA5A5' }}>{retard.length}</span>}
          </button>
        ))}
      </div>

      {onglet === 'a-facturer' ? <AFacturer onCree={ouvrir} /> : (
        <>
          <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 260px' }}><SearchInput value={recherche} onChange={setRecherche} placeholder="N° facture, client, commande…" /></div>
            <Select value={clientId} onChange={setClientId} placeholder="Tous les clients" options={(clients || []).map((c: any) => ({ value: c.id, label: c.raisonSociale }))} />
          </div>
          <Table loading={isLoading} data={liste} emptyText="Aucune facture" onRowClick={(r: any) => ouvrir(r.id)}
            columns={[
              { key: 'reference', header: 'N°', width: '150px', render: (r: any) => (
                <div><span style={styles.ref}>{r.reference || '(brouillon)'}</span>{r.type === 'AVOIR' && <div style={{ color: '#FCA5A5', fontSize: '0.72rem', fontWeight: 700 }}>AVOIR</div>}</div>) },
              { key: 'client', header: 'Client', render: (r: any) => (
                <div><div style={{ color: '#C4DCF0' }}>{r.client?.raisonSociale}</div>{r.commande && <div style={styles.sous}>{r.commande.reference}</div>}</div>) },
              { key: 'date', header: 'Date', width: '100px', render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateFacture)}</span> },
              { key: 'ech', header: 'Échéance', width: '120px', render: (r: any) => r.type === 'FACTURE' && r.dateEcheance ? (
                <div><span style={{ color: r.joursRetard > 0 ? '#FCA5A5' : '#5A7A90', fontSize: '0.82rem' }}>{fmtDate(r.dateEcheance)}</span>
                  {r.joursRetard > 0 && <div style={{ color: '#FCA5A5', fontSize: '0.72rem' }}>{r.joursRetard} j de retard</div>}</div>) : <span style={{ color: '#2D4A5E' }}>—</span> },
              { key: 'ttc', header: 'TTC', width: '120px', render: (r: any) => <span style={{ color: r.type === 'AVOIR' ? '#FCA5A5' : '#C4DCF0', fontWeight: 600 }}>{r.type === 'AVOIR' ? '−' : ''}{fmtEur(r.montantTtc)}</span> },
              { key: 'reste', header: 'Reste dû', width: '120px', render: (r: any) => r.resteARegler > 0 ? <b style={{ color: '#FCD34D' }}>{fmtEur(r.resteARegler)}</b> : <span style={{ color: '#2D4A5E' }}>—</span> },
              { key: 'statut', header: 'Statut', width: '150px', render: (r: any) => <StatutBadge statut={r.statut} table={STATUT_FACTURE} /> },
            ]}
          />
        </>
      )}

      {nouvelle && <NouvelleFacture onClose={() => setNouvelle(false)} onCree={id => { setNouvelle(false); ouvrir(id); }} />}
      {parametres && <ParametresFacturation onClose={() => setParametres(false)} />}
      {ouvert && <DetailFacture id={ouvert} onClose={() => ouvrir(null)} onOuvrir={ouvrir} />}
    </div>
  );
}

/** BL expédiés non facturés : sélection de plusieurs BL d'un même client → une facture */
function AFacturer({ onCree }: { onCree: (id: string) => void }) {
  const { data, isLoading } = useAFacturer();
  const [choix, setChoix] = useState<string[]>([]);
  const creer = useActionVente((blIds: string[]) => api.post('/factures/depuis-bl', { blIds }).then(r => r.data));
  const groupes: any[] = data || [];
  const clientChoisi = groupes.find(g => choix.includes(g.blId))?.client.id;
  const basculer = (id: string) => setChoix(c => c.includes(id) ? c.filter(x => x !== id) : [...c, id]);

  return (
    <>
      <div style={{ ...styles.info, marginBottom: '12px' }}>Cochez un ou plusieurs BL d'un même client pour les regrouper sur une facture (facture brouillon, vérifiable avant émission).</div>
      <Table loading={isLoading} data={groupes.map(g => ({ ...g, id: g.blId }))} emptyText="Toutes les livraisons expédiées sont facturées"
        columns={[
          { key: 'c', header: '', width: '40px', render: (g: any) => (
            <input type="checkbox" checked={choix.includes(g.blId)} disabled={!!clientChoisi && clientChoisi !== g.client.id} onChange={() => basculer(g.blId)} />) },
          { key: 'bl', header: 'BL', width: '150px', render: (g: any) => <div><span style={styles.ref}>{g.reference}</span><div style={styles.sous}>{fmtDate(g.dateExpedition)}</div></div> },
          { key: 'client', header: 'Client', render: (g: any) => <div><div style={{ color: '#C4DCF0' }}>{g.client.raisonSociale}</div><div style={styles.sous}>{g.commande.reference}</div></div> },
          { key: 'l', header: 'Contenu', render: (g: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>{g.lignes.map((l: any) => `${fmtQte(l.quantite)} × ${l.article}`).join(', ')}</span> },
          { key: 'ht', header: 'Montant HT', width: '130px', render: (g: any) => <b style={{ color: '#C4DCF0' }}>{fmtEur(g.montantHt)}</b> },
        ]}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
        <Button disabled={!choix.length || creer.isPending} onClick={async () => {
          try { const f = await creer.mutateAsync(choix); setChoix([]); onCree(f.id); } catch (e) { alert(messageErreur(e)); }
        }}>🧾 Facturer {choix.length ? `${choix.length} BL` : 'la sélection'}</Button>
      </div>
    </>
  );
}

function NouvelleFacture({ onClose, onCree }: { onClose: () => void; onCree: (id: string) => void }) {
  const { data: clients } = useClients({ actif: 'true' });
  const [clientId, setClientId] = useState('');
  const creer = useActionVente((d: any) => api.post('/factures', d).then(r => r.data));
  return (
    <Modal title="Facture libre" onClose={onClose} width="480px">
      <p style={styles.sous}>Pour une prestation ou une vente sans livraison. Les factures de marchandises se créent depuis les BL (onglet « À facturer »).</p>
      <FormField label="Client" required>
        <Select value={clientId} onChange={setClientId} options={(clients || []).map((c: any) => ({ value: c.id, label: `${c.code} — ${c.raisonSociale}` }))} placeholder="Sélectionner…" />
      </FormField>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button disabled={!clientId || creer.isPending} onClick={async () => {
          try { const f = await creer.mutateAsync({ clientId }); onCree(f.id); } catch (e) { alert(messageErreur(e)); }
        }}>Créer le brouillon</Button>
      </div>
    </Modal>
  );
}

function DetailFacture({ id, onClose, onOuvrir }: { id: string; onClose: () => void; onOuvrir: (id: string) => void }) {
  const navigate = useNavigate();
  const { data: f, isLoading } = useFacture(id);
  const { data: societe } = useParametresSociete();
  const action = useActionVente((fn: () => Promise<any>) => fn());
  const [reglement, setReglement] = useState<null | { montant: string; mode: string; dateReglement: string; reference: string }>(null);
  const [avoir, setAvoir] = useState<null | { motif: string; quantites: Record<string, string> }>(null);
  const [emission, setEmission] = useState<null | { dateFacture: string }>(null);

  if (isLoading || !f) return <Modal title="Facture" onClose={onClose} width="1000px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const brouillon = f.statut === 'BROUILLON';
  const estAvoir = f.type === 'AVOIR';
  const executer = async (fn: () => Promise<any>, apres?: (r: any) => void) => {
    try { const r = await action.mutateAsync(fn); apres?.(r); } catch (e) { alert(messageErreur(e)); }
  };
  const titre = `${estAvoir ? 'Avoir' : 'Facture'} ${f.reference || '(brouillon)'}`;

  return (
    <Modal title={titre} onClose={onClose} width="1000px">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '16px', flexWrap: 'wrap' }}>
        <div style={styles.grille('repeat(5, minmax(110px, auto))')}>
          <Champ label="Client">{f.client?.raisonSociale}</Champ>
          <Champ label="Date">{fmtDate(f.dateFacture)}</Champ>
          {!estAvoir && <Champ label="Échéance"><span style={{ color: f.joursRetard > 0 ? '#FCA5A5' : undefined }}>{fmtDate(f.dateEcheance)}{f.joursRetard > 0 ? ` (${f.joursRetard} j de retard)` : ''}</span></Champ>}
          {f.commande && <Champ label="Commande"><span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => navigate(`/ventes/commandes?id=${f.commande.id}`)}>{f.commande.reference}</span></Champ>}
          {estAvoir && f.factureOrigine && <Champ label="Sur facture"><span style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(f.factureOrigine.id)}>{f.factureOrigine.reference}</span></Champ>}
          <Champ label="Statut"><StatutBadge statut={f.statut} table={STATUT_FACTURE} /></Champ>
        </div>
        <Button variant="secondary" size="sm" onClick={() => imprimerDocument(estAvoir ? 'AVOIR' : 'FACTURE', f, societe)}>🖨 Imprimer / PDF</Button>
      </div>
      {f.bonsLivraison?.length > 0 && <div style={{ ...styles.sous, marginTop: '8px' }}>Livraisons : {f.bonsLivraison.map((b: any) => b.reference).join(', ')}</div>}
      {brouillon && <div style={{ ...styles.info, marginTop: '10px' }}>Brouillon : vérifiez les lignes puis émettez. À l'émission, la facture reçoit son numéro définitif et ne peut plus être modifiée (une correction se fait par avoir).</div>}

      <div style={styles.titreSection}>Lignes</div>
      <Table data={f.lignes} emptyText="Aucune ligne"
        columns={[
          { key: 'a', header: 'Désignation', render: (l: any) => <div>{l.article && <div style={styles.ref}>{l.article.reference}</div>}<div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.designation}</div></div> },
          { key: 'q', header: 'Qté', width: '80px', render: (l: any) => fmtQte(l.quantite) },
          { key: 'pu', header: 'P.U. HT', width: '130px', render: (l: any) => (
            <span>{fmtEur(l.prixUnitaire)}{brouillon && (
              <span title="Modifier le prix" style={{ cursor: 'pointer', marginLeft: '6px', color: '#4FC3F7' }} onClick={() => {
                const v = prompt(`Nouveau prix unitaire HT pour « ${l.designation} »`, String(Number(l.prixUnitaire)));
                if (v !== null && v !== '' && Number(v) >= 0) executer(() => api.put(`/factures/${id}/lignes/${l.id}`, { quantite: Number(l.quantite), prixUnitaire: Number(v.replace(',', '.')) }));
              }}>✎</span>)}</span>) },
          { key: 'r', header: 'Remise', width: '70px', render: (l: any) => Number(l.remisePct) ? `${Number(l.remisePct)} %` : '—' },
          { key: 't', header: 'TVA', width: '70px', render: (l: any) => `${Number(l.tauxTva)} %` },
          { key: 'ht', header: 'Total HT', width: '120px', render: (l: any) => <b style={{ color: '#C4DCF0' }}>{fmtEur(l.montantHt)}</b> },
          { key: 'x', header: '', width: '50px', render: (l: any) => brouillon && (
            <Button size="sm" variant="ghost" onClick={() => executer(() => api.delete(`/factures/${id}/lignes/${l.id}`))}>✕</Button>) },
        ]}
      />
      {brouillon && !estAvoir && (
        <div style={{ marginTop: '10px' }}>
          <AjoutLigne clientId={f.clientId} libre enCours={action.isPending} onAjouter={l => executer(() => api.post(`/factures/${id}/lignes`, l))} />
        </div>
      )}
      <Totaux doc={f} />

      {!brouillon && (
        <>
          <div style={styles.titreSection}>{estAvoir ? 'Imputations et remboursements' : 'Règlements'}</div>
          {f.reglements.length === 0 && <div style={styles.sous}>Aucun</div>}
          {f.reglements.map((r: any) => (
            <div key={r.id} style={{ display: 'flex', gap: '12px', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.06)' }}>
              <span style={{ color: '#5A7A90', fontSize: '0.82rem', width: '90px' }}>{fmtDate(r.dateReglement)}</span>
              <span style={{ color: '#C4DCF0', width: '120px' }}>{MODES_REGLEMENT.find(m => m.value === r.mode)?.label || (r.mode === 'AVOIR' ? 'Avoir' : r.mode)}</span>
              <span style={{ ...styles.sous, flex: 1 }}>{r.reference || ''}</span>
              <b style={{ color: '#4ADE80' }}>{fmtEur(r.montant)}</b>
              {r.mode !== 'AVOIR'
                ? <Button size="sm" variant="ghost" onClick={() => confirm('Supprimer ce règlement ?') && executer(() => api.delete(`/factures/${id}/reglements/${r.id}`))}>✕</Button>
                : <span style={{ width: '38px' }} />}
            </div>
          ))}
          {f.resteARegler > 0 && <div style={{ textAlign: 'right', marginTop: '8px', color: '#FCD34D', fontWeight: 700 }}>{estAvoir ? 'Reste à rembourser' : 'Reste à régler'} : {fmtEur(f.resteARegler)}</div>}
          {f.avoirs?.length > 0 && (
            <div style={{ marginTop: '10px', display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={styles.sous}>Avoirs :</span>
              {f.avoirs.map((a: any) => (
                <span key={a.id} style={{ ...styles.ref, cursor: 'pointer' }} onClick={() => onOuvrir(a.id)}>{a.reference || 'brouillon'} (−{fmtEur(a.montant_ttc)})</span>
              ))}
            </div>
          )}
        </>
      )}

      <div style={{ display: 'flex', gap: '8px', justifyContent: 'space-between', marginTop: '20px', flexWrap: 'wrap' }}>
        <div>{brouillon && <Button variant="danger" onClick={() => confirm('Supprimer ce brouillon ? Les livraisons redeviennent à facturer.') && executer(() => api.delete(`/factures/${id}`), onClose)}>Supprimer le brouillon</Button>}</div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {!brouillon && !estAvoir && ['EMISE', 'PARTIELLEMENT_PAYEE', 'PAYEE'].includes(f.statut) && (
            <Button variant="ghost" onClick={() => setAvoir({ motif: '', quantites: Object.fromEntries(f.lignes.map((l: any) => [l.id, ''])) })}>Faire un avoir</Button>
          )}
          {['EMISE', 'PARTIELLEMENT_PAYEE'].includes(f.statut) && (
            <Button variant="secondary" onClick={() => setReglement({ montant: String(f.resteARegler), mode: 'VIREMENT', dateReglement: aujourdhui(), reference: '' })}>
              {estAvoir ? '↩ Remboursement' : '💶 Enregistrer un règlement'}
            </Button>
          )}
          {brouillon && <Button disabled={!f.lignes.length} onClick={() => setEmission({ dateFacture: aujourdhui() })}>✓ Émettre {estAvoir ? "l'avoir" : 'la facture'}</Button>}
        </div>
      </div>

      {emission && (
        <Modal title={`Émettre ${estAvoir ? "l'avoir" : 'la facture'}`} onClose={() => setEmission(null)} width="440px">
          <FormField label="Date"><Input value={emission.dateFacture} onChange={v => setEmission({ dateFacture: v })} type="date" /></FormField>
          <p style={styles.sous}>Numérotation continue : la date ne peut pas précéder celle de la dernière pièce émise. Montant : {fmtEur(f.montantTtc)} TTC.</p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setEmission(null)}>Annuler</Button>
            <Button disabled={action.isPending} onClick={() => executer(() => api.post(`/factures/${id}/emettre`, { dateFacture: emission.dateFacture }), () => setEmission(null))}>Émettre</Button>
          </div>
        </Modal>
      )}

      {reglement && (
        <Modal title={estAvoir ? 'Remboursement' : 'Règlement'} onClose={() => setReglement(null)} width="480px">
          <div style={styles.grille('1fr 1fr')}>
            <FormField label="Montant (€)" required><Input value={reglement.montant} onChange={v => setReglement(r => r && ({ ...r, montant: v }))} type="number" /></FormField>
            <FormField label="Date"><Input value={reglement.dateReglement} onChange={v => setReglement(r => r && ({ ...r, dateReglement: v }))} type="date" /></FormField>
            <FormField label="Mode"><Select value={reglement.mode} onChange={v => setReglement(r => r && ({ ...r, mode: v }))} options={MODES_REGLEMENT} /></FormField>
            <FormField label="Référence"><Input value={reglement.reference} onChange={v => setReglement(r => r && ({ ...r, reference: v }))} placeholder="N° de chèque, virement…" /></FormField>
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setReglement(null)}>Annuler</Button>
            <Button disabled={!(Number(reglement.montant) > 0) || action.isPending} onClick={() => executer(() => api.post(`/factures/${id}/reglements`, {
              montant: Number(reglement.montant), mode: reglement.mode, dateReglement: reglement.dateReglement, reference: reglement.reference || undefined,
            }), () => setReglement(null))}>Enregistrer</Button>
          </div>
        </Modal>
      )}

      {avoir && (
        <Modal title={`Avoir sur ${f.reference}`} onClose={() => setAvoir(null)} width="720px">
          <p style={styles.sous}>Laissez les quantités vides pour un avoir total, ou indiquez les quantités reprises (retour, pièces défectueuses). L'avoir est créé en brouillon ; à son émission il est déduit du reste dû de la facture.</p>
          <Table data={f.lignes} columns={[
            { key: 'd', header: 'Ligne', render: (l: any) => <span style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{l.designation}</span> },
            { key: 'q', header: 'Facturé', width: '90px', render: (l: any) => fmtQte(l.quantite) },
            { key: 'pu', header: 'P.U. HT', width: '110px', render: (l: any) => fmtEur(l.prixUnitaire) },
            { key: 'a', header: 'À reprendre', width: '120px', render: (l: any) => (
              <Input value={avoir.quantites[l.id]} type="number" onChange={v => setAvoir(a => a && ({ ...a, quantites: { ...a.quantites, [l.id]: v } }))} />) },
          ]} />
          <FormField label="Motif"><Input value={avoir.motif} onChange={v => setAvoir(a => a && ({ ...a, motif: v }))} placeholder="Retour, défaut qualité, geste commercial…" /></FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setAvoir(null)}>Annuler</Button>
            <Button disabled={action.isPending} onClick={() => {
              const lignes = Object.entries(avoir.quantites).filter(([, q]) => Number(q) > 0).map(([ligneFactureId, q]) => ({ ligneFactureId, quantite: Number(q) }));
              executer(() => api.post(`/factures/${id}/avoir`, { motif: avoir.motif || undefined, ...(lignes.length ? { lignes } : {}) }).then(r => r.data),
                a => { setAvoir(null); onOuvrir(a.id); });
            }}>Créer l'avoir (brouillon)</Button>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

function ParametresFacturation({ onClose }: { onClose: () => void }) {
  const { data } = useParametresSociete();
  const modifier = useModifierParametres();
  const [p, setP] = useState<any>(null);
  useEffect(() => { if (data && !p) setP({ ...data }); }, [data, p]);
  if (!p) return <Modal title="Paramètres de facturation" onClose={onClose} width="720px"><div style={{ color: '#3A6278' }}>Chargement…</div></Modal>;
  const set = (k: string) => (v: string) => setP((x: any) => ({ ...x, [k]: v }));
  const champs: [string, string, string?][] = [
    ['raisonSociale', 'Raison sociale'], ['formeJuridique', 'Forme juridique', 'SAS, SARL…'], ['capital', 'Capital', '10 000 €'],
    ['siret', 'SIRET'], ['rcs', 'RCS', 'Versailles B 123 456 789'], ['tvaIntracom', 'N° TVA intracommunautaire'],
    ['adresse', 'Adresse'], ['codePostal', 'Code postal'], ['ville', 'Ville'], ['pays', 'Pays'],
    ['telephone', 'Téléphone'], ['email', 'Email'], ['iban', 'IBAN'], ['bic', 'BIC'],
  ];
  return (
    <Modal title="Paramètres de facturation" onClose={onClose} width="760px">
      <p style={styles.sous}>Ces informations apparaissent sur les devis, confirmations, BL, factures et avoirs imprimés.</p>
      <div style={styles.grille('1fr 1fr')}>
        {champs.map(([k, l, ph]) => <FormField key={k} label={l}><Input value={p[k] || ''} onChange={set(k)} placeholder={ph} /></FormField>)}
        <FormField label="Validité des devis (jours)"><Input value={String(p.validiteDevisJours ?? 30)} onChange={set('validiteDevisJours')} type="number" /></FormField>
      </div>
      <FormField label="Mentions légales en pied de facture">
        <textarea value={p.mentionsFacture || ''} onChange={e => set('mentionsFacture')(e.target.value)} rows={3}
          style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(79,195,247,0.15)', borderRadius: '8px', color: '#C4DCF0', padding: '8px', fontFamily: 'inherit', fontSize: '0.85rem' }} />
      </FormField>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <Button variant="ghost" onClick={onClose}>Annuler</Button>
        <Button disabled={modifier.isPending} onClick={async () => {
          try {
            const payload: any = {};
            [...champs.map(c => c[0]), 'mentionsFacture'].forEach(k => { if (p[k] !== null && p[k] !== undefined && p[k] !== '') payload[k] = p[k]; });
            payload.validiteDevisJours = Number(p.validiteDevisJours) || 30;
            await modifier.mutateAsync(payload); onClose();
          } catch (e) { alert(messageErreur(e)); }
        }}>Enregistrer</Button>
      </div>
    </Modal>
  );
}
