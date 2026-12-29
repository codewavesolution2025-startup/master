import { useState, useEffect, ReactNode } from 'react';
import { useArticles } from '../../hooks/useReferentiels';
import { prixPropose } from '../../hooks/useVentes';
import { Button, Select, Input, Badge } from '../../components/ui';

// ═══════════════════════════════════════════════════════════════════════════
// Éléments communs des écrans de vente : formats, statuts, saisie de lignes,
// totaux, documents imprimables (devis, confirmation, BL, facture, avoir)
// ═══════════════════════════════════════════════════════════════════════════

export const fmtEur = (v: any, dec = 2) =>
  `${Number(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}\u00a0€`;
export const fmtQte = (v: any) => Number(v || 0).toLocaleString('fr-FR', { maximumFractionDigits: 3 });
export const fmtDate = (d?: string | null) => {
  if (!d) return '—';
  const s = String(d);
  // Dates SQL (AAAA-MM-JJ) : pas de conversion de fuseau
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : new Date(s).toLocaleDateString('fr-FR');
};
export const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

type V = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent';
export const STATUT_DEVIS: Record<string, { label: string; variant: V }> = {
  BROUILLON: { label: 'Brouillon', variant: 'neutral' },
  ENVOYE: { label: 'Envoyé', variant: 'info' },
  ACCEPTE: { label: 'Accepté', variant: 'success' },
  REFUSE: { label: 'Refusé', variant: 'danger' },
  EXPIRE: { label: 'Expiré', variant: 'warning' },
  TRANSFORME: { label: 'Commandé', variant: 'accent' },
};
export const STATUT_COMMANDE: Record<string, { label: string; variant: V }> = {
  RECUE: { label: 'Reçue', variant: 'info' },
  VALIDEE: { label: 'Validée', variant: 'info' },
  PLANIFIEE: { label: 'Planifiée', variant: 'info' },
  EN_PREPARATION: { label: 'En préparation', variant: 'warning' },
  PREPAREE: { label: 'Préparée', variant: 'warning' },
  PARTIELLEMENT_EXPEDIEE: { label: 'Partiellement expédiée', variant: 'accent' },
  EXPEDIEE: { label: 'Expédiée', variant: 'success' },
  LIVREE: { label: 'Livrée', variant: 'success' },
  FACTUREE: { label: 'Facturée', variant: 'success' },
  CLOSE: { label: 'Close', variant: 'neutral' },
  ANNULEE: { label: 'Annulée', variant: 'danger' },
};
export const STATUT_BL: Record<string, { label: string; variant: V }> = {
  PREPARE: { label: 'En préparation', variant: 'warning' },
  EXPEDIE: { label: 'Expédié', variant: 'info' },
  LIVRE: { label: 'Livré', variant: 'success' },
};
export const STATUT_FACTURE: Record<string, { label: string; variant: V }> = {
  BROUILLON: { label: 'Brouillon', variant: 'neutral' },
  EMISE: { label: 'À régler', variant: 'info' },
  PARTIELLEMENT_PAYEE: { label: 'Partiellement réglée', variant: 'warning' },
  PAYEE: { label: 'Réglée', variant: 'success' },
  ANNULEE: { label: 'Annulée', variant: 'danger' },
};
export const MODES_REGLEMENT = [
  { value: 'VIREMENT', label: 'Virement' }, { value: 'CHEQUE', label: 'Chèque' }, { value: 'CB', label: 'Carte bancaire' },
  { value: 'LCR', label: 'LCR' }, { value: 'TRAITE', label: 'Traite' }, { value: 'ESPECES', label: 'Espèces' }, { value: 'AUTRE', label: 'Autre' },
];
export const TAUX_TVA = [
  { value: '20', label: '20 %' }, { value: '10', label: '10 %' }, { value: '5.5', label: '5,5 %' }, { value: '2.1', label: '2,1 %' }, { value: '0', label: '0 %' },
];

export function StatutBadge({ statut, table }: { statut: string; table: Record<string, { label: string; variant: V }> }) {
  const s = table[statut];
  return <Badge variant={s?.variant || 'neutral'}>{s?.label || statut}</Badge>;
}

export const styles = {
  ref: { fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' } as const,
  sous: { color: '#3A6278', fontSize: '0.75rem' } as const,
  titreSection: { color: '#5A7A90', fontSize: '0.75rem', textTransform: 'uppercase' as const, letterSpacing: '0.05em', margin: '18px 0 8px', fontWeight: 700 },
  grille: (cols: string) => ({ display: 'grid', gridTemplateColumns: cols, gap: '0 16px' }),
  info: { background: 'rgba(79,195,247,0.06)', border: '1px solid rgba(79,195,247,0.15)', borderRadius: '8px', padding: '8px 12px', color: '#94A3B8', fontSize: '0.8rem' } as const,
};

export function Champ({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div style={{ color: '#3A6278', fontSize: '0.72rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
      <div style={{ color: '#C4DCF0', fontSize: '0.88rem', marginTop: '2px' }}>{children}</div>
    </div>
  );
}

// ── Totaux ──────────────────────────────────────────────────────────────────
export function Totaux({ doc }: { doc: any }) {
  const ventil: any[] = doc.ventilationTva || [];
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
      <div style={{ minWidth: '260px', fontSize: '0.88rem' }}>
        <Ligne l="Total HT" v={fmtEur(doc.montantHt)} />
        {ventil.length > 1
          ? ventil.map(t => <Ligne key={t.taux} l={`TVA ${String(t.taux).replace('.', ',')} % (base ${fmtEur(t.base)})`} v={fmtEur(t.tva)} petit />)
          : <Ligne l={`TVA${ventil[0] ? ` ${String(ventil[0].taux).replace('.', ',')} %` : ''}`} v={fmtEur(doc.montantTva)} />}
        <div style={{ borderTop: '1px solid rgba(79,195,247,0.2)', marginTop: '6px', paddingTop: '6px' }}>
          <Ligne l="Total TTC" v={fmtEur(doc.montantTtc)} fort />
        </div>
      </div>
    </div>
  );
}
function Ligne({ l, v, fort, petit }: { l: string; v: string; fort?: boolean; petit?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', padding: '2px 0', fontSize: petit ? '0.78rem' : undefined }}>
      <span style={{ color: '#5A7A90' }}>{l}</span>
      <span style={{ color: fort ? '#4ADE80' : '#C4DCF0', fontWeight: fort ? 800 : 600, fontSize: fort ? '1.05rem' : undefined }}>{v}</span>
    </div>
  );
}

// ── Saisie d'une ligne (article, quantité, prix proposé par les tarifs) ─────
export interface LigneSaisie { articleId: string; quantite: string; prixUnitaire: string; remisePct: string; tauxTva: string; designation?: string }
export const LIGNE_VIDE: LigneSaisie = { articleId: '', quantite: '1', prixUnitaire: '', remisePct: '', tauxTva: '' };

/**
 * Formulaire d'ajout de ligne : à la sélection d'un article (ou changement de quantité),
 * le prix, la remise et la TVA sont proposés par le serveur (tarifs client, tarif général, prix article).
 * `libre` autorise une ligne sans article (frais de port, prestation).
 */
export function AjoutLigne({ clientId, onAjouter, enCours, libre, types }: {
  clientId?: string; onAjouter: (l: any) => Promise<void> | void; enCours?: boolean; libre?: boolean; types?: string;
}) {
  const [l, setL] = useState<LigneSaisie & { designation: string }>({ ...LIGNE_VIDE, designation: '' });
  const [source, setSource] = useState('');
  const [recherche, setRecherche] = useState('');
  const { data: articlesData } = useArticles({ limit: 100, actif: 'true', search: recherche || undefined, type: types, vendable: 'true', exclureModeles: 'true' });
  const articles: any[] = articlesData?.data || [];
  const options = articles.map(a => ({ value: a.id, label: `${a.reference} — ${a.designation}${a.couleur ? ` · ${a.couleur.libelle}` : ''}` }));
  const set = (k: string) => (v: string) => setL(x => ({ ...x, [k]: v }));

  // Prix proposé à chaque changement d'article ou de quantité
  useEffect(() => {
    if (!l.articleId || !(Number(l.quantite) > 0)) return;
    let annule = false;
    prixPropose(l.articleId, clientId, Number(l.quantite)).then(p => {
      if (annule) return;
      setL(x => ({ ...x, prixUnitaire: String(p.prixUnitaire), remisePct: String(p.remisePct), tauxTva: String(p.tauxTva) }));
      setSource(p.source === 'TARIF_CLIENT' ? 'tarif client' : p.source === 'TARIF_GENERAL' ? 'tarif par quantité' : 'prix catalogue');
    }).catch(() => {});
    return () => { annule = true; };
  }, [l.articleId, l.quantite, clientId]);

  const valide = (l.articleId || (libre && l.designation)) && Number(l.quantite) > 0 && l.prixUnitaire !== '';
  const ajouter = async () => {
    await onAjouter({
      ...(l.articleId ? { articleId: l.articleId } : { designation: l.designation }),
      quantite: Number(l.quantite),
      prixUnitaire: Number(l.prixUnitaire),
      remisePct: Number(l.remisePct || 0),
      ...(l.tauxTva !== '' ? { tauxTva: Number(l.tauxTva) } : {}),
    });
    setL({ ...LIGNE_VIDE, designation: '' }); setSource('');
  };

  return (
    <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px dashed rgba(79,195,247,0.2)', borderRadius: '10px', padding: '12px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: '2.4fr 0.8fr 1fr 0.7fr 0.8fr auto', gap: '8px', alignItems: 'end' }}>
        <div>
          <div style={styles.sous}>Article{libre ? ' (ou texte libre)' : ''}</div>
          <Input value={recherche} onChange={setRecherche} placeholder="Filtrer : référence, désignation…" />
          <div style={{ marginTop: '4px' }}>
            <Select value={l.articleId} onChange={v => setL(x => ({ ...x, articleId: v, designation: '' }))} options={options} placeholder={libre ? 'Aucun (ligne libre)' : 'Choisir…'} />
          </div>
          {libre && !l.articleId && (
            <div style={{ marginTop: '4px' }}><Input value={l.designation} onChange={set('designation')} placeholder="Désignation : frais de port, prestation…" /></div>
          )}
        </div>
        <div><div style={styles.sous}>Quantité</div><Input value={l.quantite} onChange={set('quantite')} type="number" /></div>
        <div><div style={styles.sous}>Prix unit. HT</div><Input value={l.prixUnitaire} onChange={set('prixUnitaire')} type="number" /></div>
        <div><div style={styles.sous}>Remise %</div><Input value={l.remisePct} onChange={set('remisePct')} type="number" /></div>
        <div><div style={styles.sous}>TVA</div><Select value={l.tauxTva === '' ? '' : String(Number(l.tauxTva))} onChange={set('tauxTva')} options={TAUX_TVA} placeholder="Auto" /></div>
        <Button onClick={ajouter} disabled={!valide || enCours}>+ Ajouter</Button>
      </div>
      {source && <div style={{ ...styles.sous, marginTop: '6px' }}>Prix proposé : {source} — modifiable avant ajout</div>}
    </div>
  );
}

// ── Documents imprimables ───────────────────────────────────────────────────
const echapper = (s: any) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const eur = (v: any) => Number(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

export type TypeDocument = 'DEVIS' | 'COMMANDE' | 'BL' | 'FACTURE' | 'AVOIR';

/** Ouvre le document dans une nouvelle fenêtre prête à imprimer / enregistrer en PDF */
export function imprimerDocument(type: TypeDocument, doc: any, societe: any) {
  const client = doc.client || doc.commande?.client || {};
  const titres: Record<TypeDocument, string> = {
    DEVIS: 'DEVIS', COMMANDE: 'CONFIRMATION DE COMMANDE', BL: 'BON DE LIVRAISON', FACTURE: 'FACTURE', AVOIR: 'AVOIR',
  };
  const avecPrix = type !== 'BL';
  const lignes: any[] = doc.lignes || [];

  const lignesHtml = lignes.map(l => {
    const designation = l.designation || l.article?.designation || '';
    const ref = l.article?.reference ? `<div class="ref">${echapper(l.article.reference)}</div>` : '';
    const qte = l.quantite ?? l.quantiteCommandee;
    if (!avecPrix) {
      return `<tr><td>${ref}${echapper(designation)}${l.lot ? `<div class="ref">Lot ${echapper(l.lot.numero)}</div>` : ''}</td>
        <td class="n">${Number(qte).toLocaleString('fr-FR')}</td><td>${echapper(l.article?.uniteMesure || '')}</td></tr>`;
    }
    const ht = l.montantHt ?? Number(qte) * Number(l.prixUnitaire) * (1 - Number(l.remisePct || 0) / 100);
    return `<tr><td>${ref}${echapper(designation)}</td>
      <td class="n">${Number(qte).toLocaleString('fr-FR')}</td>
      <td class="n">${eur(l.prixUnitaire)}</td>
      <td class="n">${Number(l.remisePct) ? `${Number(l.remisePct).toLocaleString('fr-FR')} %` : ''}</td>
      <td class="n">${Number(l.tauxTva).toLocaleString('fr-FR')} %</td>
      <td class="n">${eur(ht)}</td></tr>`;
  }).join('');

  const ventil: any[] = doc.ventilationTva || [];
  const totaux = avecPrix ? `
    <table class="totaux">
      <tr><td>Total HT</td><td class="n">${eur(doc.montantHt)}</td></tr>
      ${ventil.map(t => `<tr><td>TVA ${String(t.taux).replace('.', ',')} % sur ${eur(t.base)}</td><td class="n">${eur(t.tva)}</td></tr>`).join('')}
      <tr class="ttc"><td>Total TTC${type === 'AVOIR' ? ' (en votre faveur)' : ''}</td><td class="n">${eur(doc.montantTtc)}</td></tr>
      ${type === 'FACTURE' && Number(doc.montantRegle) > 0 ? `<tr><td>Déjà réglé</td><td class="n">${eur(doc.montantRegle)}</td></tr>
        <tr class="ttc"><td>Reste à payer</td><td class="n">${eur(doc.resteARegler)}</td></tr>` : ''}
    </table>` : '';

  const infos: [string, string][] = [];
  const date = doc.dateFacture || doc.dateDevis || doc.dateCommande || doc.dateExpedition || doc.createdAt;
  infos.push(['Date', fmtDate(date)]);
  if (type === 'DEVIS' && doc.dateValidite) infos.push(['Valable jusqu\'au', fmtDate(doc.dateValidite)]);
  if (type === 'FACTURE' && doc.dateEcheance) infos.push(['Échéance', fmtDate(doc.dateEcheance)]);
  if (doc.refClient || doc.commande?.refClient) infos.push(['Votre référence', doc.refClient || doc.commande?.refClient]);
  if (doc.commande?.reference && type !== 'COMMANDE') infos.push(['Commande', doc.commande.reference]);
  if (type === 'AVOIR' && doc.factureOrigine) infos.push(['Sur facture', doc.factureOrigine.reference]);
  if (type === 'BL') {
    if (doc.transporteur) infos.push(['Transporteur', doc.transporteur]);
    if (doc.numeroTracking) infos.push(['N° de suivi', doc.numeroTracking]);
    infos.push(['Colis', String(doc.nbColis ?? 1)]);
  }
  if (type === 'COMMANDE' && doc.dateLivraisonPrev) infos.push(['Livraison prévue', fmtDate(doc.dateLivraisonPrev)]);

  const s = societe || {};
  const adresseSociete = [s.adresse, [s.codePostal, s.ville].filter(Boolean).join(' '), s.pays].filter(Boolean).map(echapper).join('<br>');
  const adresseClient = [client.adresse, [client.codePostal, client.ville].filter(Boolean).join(' '), client.pays].filter(Boolean).map(echapper).join('<br>');
  const adresseLivraison = type === 'BL' || type === 'COMMANDE' ? (doc.adresseLivraison || doc.commande?.adresseLivraison) : null;

  const pied = [
    [s.raisonSociale, s.formeJuridique, s.capital ? `au capital de ${s.capital}` : ''].filter(Boolean).join(' '),
    [s.siret ? `SIRET ${s.siret}` : '', s.rcs ? `RCS ${s.rcs}` : '', s.tvaIntracom ? `TVA ${s.tvaIntracom}` : ''].filter(Boolean).join(' — '),
  ].filter(Boolean).map(echapper).join('<br>');

  const conditions = type === 'FACTURE' ? `
      <div class="bloc"><b>Conditions de paiement :</b> ${doc.dateEcheance ? `à régler au plus tard le ${fmtDate(doc.dateEcheance)}` : 'à réception'}.
      ${s.iban ? `<br>Règlement par virement : IBAN ${echapper(s.iban)}${s.bic ? ` — BIC ${echapper(s.bic)}` : ''}` : ''}
      ${client.exonereTva ? '<br>Exonération de TVA : art. 262 ter I du CGI (livraison intracommunautaire) ou art. 262 I (export).' : ''}
      ${s.mentionsFacture ? `<br><span class="petit">${echapper(s.mentionsFacture)}</span>` : ''}</div>`
    : type === 'DEVIS' ? `<div class="bloc">${doc.conditions ? echapper(doc.conditions) + '<br>' : ''}
      Devis valable jusqu'au ${fmtDate(doc.dateValidite)}. Bon pour accord (date, signature et cachet) :<div class="signature"></div></div>`
    : type === 'BL' ? `<div class="bloc">Réception de la marchandise (date, nom, signature) :<div class="signature"></div></div>` : '';

  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${titres[type]} ${echapper(doc.reference || 'brouillon')}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #1e293b; font-size: 11pt; margin: 0; }
    .entete { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
    .societe b { font-size: 14pt; color: #0f4c81; }
    .titre { text-align: right; }
    .titre h1 { margin: 0; font-size: 20pt; color: #0f4c81; letter-spacing: 1px; }
    .titre .num { font-size: 12pt; font-weight: 600; margin-top: 4px; }
    .brouillon { color: #b91c1c; font-weight: 700; }
    .adresses { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 18px; }
    .client { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 14px; min-width: 45%; }
    .infos td { padding: 1px 12px 1px 0; } .infos td:first-child { color: #64748b; }
    table.lignes { width: 100%; border-collapse: collapse; margin-top: 8px; }
    table.lignes th { background: #0f4c81; color: #fff; text-align: left; padding: 6px 8px; font-size: 9.5pt; }
    table.lignes td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .n { text-align: right; white-space: nowrap; }
    .ref { color: #64748b; font-size: 8.5pt; }
    table.totaux { margin: 12px 0 0 auto; border-collapse: collapse; min-width: 45%; }
    table.totaux td { padding: 4px 8px; } table.totaux tr.ttc td { font-weight: 700; border-top: 2px solid #0f4c81; font-size: 12pt; }
    .bloc { margin-top: 18px; font-size: 9.5pt; line-height: 1.5; }
    .petit { color: #64748b; font-size: 8.5pt; }
    .signature { height: 60px; border: 1px dashed #94a3b8; border-radius: 6px; margin-top: 6px; width: 50%; }
    .pied { position: fixed; bottom: 0; left: 0; right: 0; text-align: center; font-size: 8pt; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 4px; }
    @media screen { body { max-width: 210mm; margin: 20px auto; padding: 0 14mm 40px; } .pied { position: static; margin-top: 30px; } }
  </style></head><body>
  <div class="entete">
    <div class="societe"><b>${echapper(s.raisonSociale || '')}</b><br>${adresseSociete}
      ${s.telephone ? `<br>Tél. ${echapper(s.telephone)}` : ''}${s.email ? `<br>${echapper(s.email)}` : ''}</div>
    <div class="titre"><h1>${titres[type]}</h1>
      <div class="num">${doc.reference ? `N° ${echapper(doc.reference)}` : '<span class="brouillon">BROUILLON — non valable</span>'}</div></div>
  </div>
  <div class="adresses">
    <table class="infos">${infos.map(([k, v]) => `<tr><td>${echapper(k)}</td><td><b>${echapper(v)}</b></td></tr>`).join('')}</table>
    <div class="client"><b>${echapper(client.raisonSociale || '')}</b><br>${adresseClient}
      ${client.tvaIntracom ? `<br><span class="petit">TVA : ${echapper(client.tvaIntracom)}</span>` : ''}
      ${adresseLivraison ? `<br><span class="petit">Livraison : ${echapper(adresseLivraison)}</span>` : ''}</div>
  </div>
  <table class="lignes"><thead><tr>${avecPrix
    ? '<th>Désignation</th><th class="n">Qté</th><th class="n">P.U. HT</th><th class="n">Remise</th><th class="n">TVA</th><th class="n">Total HT</th>'
    : '<th>Désignation</th><th class="n">Quantité</th><th>Unité</th>'}</tr></thead>
  <tbody>${lignesHtml}</tbody></table>
  ${totaux}
  ${doc.notes && type !== 'BL' ? `<div class="bloc">${echapper(doc.notes)}</div>` : ''}
  ${conditions}
  <div class="pied">${pied}</div>
  <script>window.onload = () => setTimeout(() => window.print(), 300);</script>
  </body></html>`;

  const w = window.open('', '_blank');
  if (!w) { alert('Autorisez les fenêtres pop-up pour imprimer le document'); return; }
  w.document.open(); w.document.write(html); w.document.close();
}
