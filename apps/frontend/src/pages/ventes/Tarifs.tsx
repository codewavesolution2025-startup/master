import { useState } from 'react';
import { useTarifs, useActionVente, messageErreur, api } from '../../hooks/useVentes';
import { useClients, useArticles } from '../../hooks/useReferentiels';
import { Table, Button, Modal, Select, FormField, Input, Badge } from '../../components/ui';
import { fmtEur, fmtQte, fmtDate, styles } from './commun';

// ═══════════════════════════════════════════════════════════════════════════
// Tarifs : prix négociés par client, prix dégressifs par quantité (tarif général).
// Ordre d'application : tarif du client → tarif général → prix de vente de l'article
// (avec la remise par défaut du client).
// ═══════════════════════════════════════════════════════════════════════════

export default function TarifsPage() {
  const [clientFiltre, setClientFiltre] = useState('');
  const [articleFiltre, setArticleFiltre] = useState('');
  const { data, isLoading } = useTarifs({ clientId: clientFiltre, articleId: articleFiltre });
  const { data: clients } = useClients();
  const { data: articlesData } = useArticles({ limit: 200, actif: 'true', vendable: 'true', exclureModeles: 'true' });
  const vide = { id: '', clientId: '', articleId: '', quantiteMin: '1', prixUnitaire: '', remisePct: '0', dateDebut: '', dateFin: '', actif: true };
  const [form, setForm] = useState<any>(null);
  const enregistrer = useActionVente((f: any) => {
    const body = {
      clientId: f.clientId || null, articleId: f.articleId, quantiteMin: Number(f.quantiteMin) || 1,
      prixUnitaire: Number(f.prixUnitaire), remisePct: Number(f.remisePct) || 0,
      dateDebut: f.dateDebut || null, dateFin: f.dateFin || null, actif: f.actif,
    };
    return f.id ? api.put(`/ventes/tarifs/${f.id}`, body) : api.post('/ventes/tarifs', body);
  });
  const supprimer = useActionVente((id: string) => api.delete(`/ventes/tarifs/${id}`));

  const clientOptions = (clients || []).map((c: any) => ({ value: c.id, label: `${c.code} — ${c.raisonSociale}` }));
  const articleOptions = (articlesData?.data || []).map((a: any) => ({ value: a.id, label: `${a.reference} — ${a.designation}` }));
  const set = (k: string) => (v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  const aujourdhui = new Date().toISOString().slice(0, 10);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tarifs</h1>
          <p className="page-subtitle">Prix négociés par client et prix dégressifs par quantité</p>
        </div>
        <Button onClick={() => setForm(vide)}>+ Nouveau tarif</Button>
      </div>

      <div style={{ ...styles.info, marginBottom: '14px' }}>
        Prix proposé sur un devis ou une commande : <b>1.</b> tarif du client (plus grande quantité minimale atteinte) → <b>2.</b> tarif général par quantité →
        <b> 3.</b> prix de vente de l'article (fiche article) avec la remise par défaut du client. Le prix reste modifiable sur chaque ligne.
      </div>

      <div style={{ display: 'flex', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
        <Select value={clientFiltre} onChange={setClientFiltre} placeholder="Tous les tarifs" options={[{ value: 'GENERAL', label: 'Tarifs généraux' }, ...clientOptions]} />
        <Select value={articleFiltre} onChange={setArticleFiltre} placeholder="Tous les articles" options={articleOptions} />
      </div>

      <Table loading={isLoading} data={data || []} emptyText="Aucun tarif — les prix de vente des fiches articles s'appliquent"
        onRowClick={(t: any) => setForm({
          id: t.id, clientId: t.clientId || '', articleId: t.articleId, quantiteMin: String(Number(t.quantiteMin)),
          prixUnitaire: String(Number(t.prixUnitaire)), remisePct: String(Number(t.remisePct)), dateDebut: t.dateDebut || '', dateFin: t.dateFin || '', actif: t.actif,
        })}
        columns={[
          { key: 'a', header: 'Article', render: (t: any) => <div><div style={styles.ref}>{t.article?.reference}</div><div style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{t.article?.designation}</div></div> },
          { key: 'c', header: 'Client', width: '220px', render: (t: any) => t.client ? <span style={{ color: '#C4DCF0' }}>{t.client.raisonSociale}</span> : <Badge variant="accent">Tarif général</Badge> },
          { key: 'q', header: 'À partir de', width: '100px', render: (t: any) => fmtQte(t.quantiteMin) },
          { key: 'p', header: 'Prix HT', width: '120px', render: (t: any) => <b style={{ color: '#C4DCF0' }}>{fmtEur(t.prixUnitaire, 2)}</b> },
          { key: 'r', header: 'Remise', width: '80px', render: (t: any) => Number(t.remisePct) ? `${Number(t.remisePct)} %` : '—' },
          { key: 'v', header: 'Validité', width: '190px', render: (t: any) => {
            const expire = t.dateFin && t.dateFin < aujourdhui;
            return <span style={{ color: expire ? '#FCA5A5' : '#5A7A90', fontSize: '0.8rem' }}>
              {t.dateDebut || t.dateFin ? `${t.dateDebut ? fmtDate(t.dateDebut) : '…'} → ${t.dateFin ? fmtDate(t.dateFin) : '…'}` : 'Permanente'}{expire ? ' (expiré)' : ''}
            </span>;
          } },
          { key: 's', header: '', width: '80px', render: (t: any) => !t.actif && <Badge variant="neutral">Inactif</Badge> },
        ]}
      />

      {form && (
        <Modal title={form.id ? 'Modifier le tarif' : 'Nouveau tarif'} onClose={() => setForm(null)} width="600px">
          <FormField label="Article" required><Select value={form.articleId} onChange={set('articleId')} options={articleOptions} placeholder="Sélectionner…" /></FormField>
          <FormField label="Client"><Select value={form.clientId} onChange={set('clientId')} options={clientOptions} placeholder="Aucun : tarif général (tous clients)" /></FormField>
          <div style={styles.grille('1fr 1fr 1fr')}>
            <FormField label="Quantité minimale"><Input value={form.quantiteMin} onChange={set('quantiteMin')} type="number" /></FormField>
            <FormField label="Prix unitaire HT" required><Input value={form.prixUnitaire} onChange={set('prixUnitaire')} type="number" /></FormField>
            <FormField label="Remise %"><Input value={form.remisePct} onChange={set('remisePct')} type="number" /></FormField>
            <FormField label="Du"><Input value={form.dateDebut} onChange={set('dateDebut')} type="date" /></FormField>
            <FormField label="Au"><Input value={form.dateFin} onChange={set('dateFin')} type="date" /></FormField>
          </div>
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', color: '#C4DCF0', fontSize: '0.85rem', margin: '4px 0 12px' }}>
            <input type="checkbox" checked={form.actif} onChange={e => set('actif')(e.target.checked)} /> Actif
          </label>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between' }}>
            <div>{form.id && <Button variant="danger" onClick={async () => {
              if (!confirm('Supprimer ce tarif ?')) return;
              try { await supprimer.mutateAsync(form.id); setForm(null); } catch (e) { alert(messageErreur(e)); }
            }}>Supprimer</Button>}</div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <Button variant="ghost" onClick={() => setForm(null)}>Annuler</Button>
              <Button disabled={!form.articleId || form.prixUnitaire === '' || enregistrer.isPending} onClick={async () => {
                try { await enregistrer.mutateAsync(form); setForm(null); } catch (e) { alert(messageErreur(e)); }
              }}>Enregistrer</Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
