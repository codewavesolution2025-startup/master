import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGammes, useGamme } from '../../hooks/useProduction';
import { useActionMrp, messageErreur, api } from '../../hooks/useMrp';
import { usePostesCharge } from '../../hooks/useReferentiels';
import { useMachines } from '../../hooks/useRessources';
import { Table, Badge, Button, Modal, Select, FormField, Input } from '../../components/ui';
import { ChoixArticle } from './Nomenclatures';
import { fmtQte, styles } from '../ventes/commun';

// Nomenclatures : voir Nomenclatures.tsx (plusieurs nomenclatures par article, à la Odoo)
export { default as NomenclaturesPage } from './Nomenclatures';

// ═══════════════════════════════════════════════════════════════════════════
// Gammes (opérations) : postes de travail, temps, instructions, durée manuelle
// ou calculée sur les derniers OF ; une gamme peut servir à plusieurs nomenclatures
// ═══════════════════════════════════════════════════════════════════════════

const OP_VIDE = {
  id: '', numeroOp: '10', libelle: '', posteChargeId: '', machineId: '', tempsPreparation: '0', tempsUnitaire: '0', tempsNettoyage: '0',
  nbOperateurs: '1', pointDeControle: false, instructions: '', modeDuree: 'MANUEL', nbOfCalcul: '10',
};

export function GammesPage() {
  const navigate = useNavigate();
  const [articleId, setArticleId] = useState('');
  const [nouvelle, setNouvelle] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [form, setForm] = useState({ articleId: '', code: '', version: '1.0', notes: '' });
  const [op, setOp] = useState<any>(null);
  const [quantite, setQuantite] = useState('1');

  const { data: gammes, isLoading } = useGammes(articleId || undefined);
  const { data: g } = useGamme(detailId || '');
  const { data: postes } = usePostesCharge();
  const { data: machines } = useMachines({ posteChargeId: op?.posteChargeId || undefined });
  const action = useActionMrp((fn: () => Promise<any>) => fn());
  const executer = async (fn: () => Promise<any>, apres?: () => void) => {
    try { await action.mutateAsync(fn); apres?.(); } catch (e) { alert(messageErreur(e)); }
  };
  const posteOptions = (postes || []).map((p: any) => ({ value: p.id, label: `${p.code} — ${p.libelle}` }));
  const setO = (k: string) => (v: any) => setOp((o: any) => ({ ...o, [k]: v }));

  const operations: any[] = g?.operations || [];
  const q = Number(quantite) || 0;
  const totalMin = operations.reduce((s, o) => s + Number(o.tempsPreparation) + Number(o.tempsUnitaire) * q + Number(o.tempsNettoyage), 0);

  const enregistrerOp = () => {
    const body: any = {
      numeroOp: Number(op.numeroOp), libelle: op.libelle, posteChargeId: op.posteChargeId, machineId: op.machineId || undefined,
      tempsPreparation: Number(op.tempsPreparation) || 0, tempsUnitaire: Number(op.tempsUnitaire) || 0, tempsNettoyage: Number(op.tempsNettoyage) || 0,
      nbOperateurs: Number(op.nbOperateurs) || 1, pointDeControle: !!op.pointDeControle, instructions: op.instructions || undefined,
      modeDuree: op.modeDuree, nbOfCalcul: Number(op.nbOfCalcul) || 10,
    };
    executer(() => op.id ? api.put(`/gammes/operations/${op.id}`, body) : api.post(`/gammes/${detailId}/operations`, body), () => setOp(null));
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Gammes</h1>
          <p className="page-subtitle">Opérations, postes et temps — une gamme est rattachée à une ou plusieurs nomenclatures</p>
        </div>
        <Button onClick={() => { setForm({ articleId, code: '', version: '1.0', notes: '' }); setNouvelle(true); }}>+ Nouvelle gamme</Button>
      </div>

      <div style={{ marginBottom: '16px', maxWidth: '520px' }}><ChoixArticle value={articleId} onChange={setArticleId} placeholder="Tous les produits" /></div>

      <Table loading={isLoading} data={Array.isArray(gammes) ? gammes : []} emptyText="Aucune gamme" onRowClick={(r: any) => setDetailId(r.id)}
        columns={[
          { key: 'code', header: 'Code', width: '160px', render: (r: any) => <span style={styles.ref}>{r.code}</span> },
          { key: 'article', header: 'Produit', render: (r: any) => <span style={{ color: '#C4DCF0' }}>{r.article?.reference} — {r.article?.designation}</span> },
          { key: 'version', header: 'Version', width: '80px', render: (r: any) => <Badge variant="neutral">v{r.version}</Badge> },
          { key: 'statut', header: 'Statut', width: '100px', render: (r: any) => <Badge variant={r.statut === 'ACTIF' ? 'success' : r.statut === 'REVISE' ? 'warning' : 'neutral'}>{r.statut === 'ACTIF' ? 'Active' : r.statut === 'REVISE' ? 'Révisée' : 'Obsolète'}</Badge> },
          { key: 'ops', header: 'Opérations', width: '100px', render: (r: any) => <span style={{ color: '#5A7A90' }}>{(r.operations || []).length}</span> },
        ]}
      />

      {detailId && g && (
        <Modal title={`Gamme ${g.code} v${g.version} — ${g.article?.reference}`} onClose={() => setDetailId(null)} width="1000px">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap', marginBottom: '12px' }}>
            <div style={{ ...styles.sous, maxWidth: '560px' }}>
              {g.nomenclatures?.length
                ? <>Utilisée par : {g.nomenclatures.map((n: any) => <span key={n.id} style={{ ...styles.ref, cursor: 'pointer', marginRight: 8 }} onClick={() => navigate(`/production/nomenclatures?id=${n.id}`)}>{n.libelle || `v${n.version}`}</span>)}</>
                : 'Aucune nomenclature ne l\'utilise encore : choisissez-la dans les paramètres d\'une nomenclature.'}
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
              <div style={{ width: '120px' }}><FormField label="Temps pour"><Input value={quantite} onChange={setQuantite} type="number" /></FormField></div>
              <div style={{ color: '#C4DCF0', paddingBottom: '18px' }}>{Math.floor(totalMin / 60)} h {String(Math.round(totalMin % 60)).padStart(2, '0')}</div>
              {g.statut !== 'OBSOLETE' && <div style={{ paddingBottom: '14px' }}><Button size="sm" onClick={() => setOp({ ...OP_VIDE, numeroOp: String((operations[operations.length - 1]?.numeroOp || 0) + 10) })}>+ Opération</Button></div>}
            </div>
          </div>
          <Table data={operations} emptyText="Aucune opération" onRowClick={(o: any) => g.statut !== 'OBSOLETE' && setOp({
            id: o.id, numeroOp: String(o.numeroOp), libelle: o.libelle, posteChargeId: o.posteChargeId, machineId: o.machineId || '',
            tempsPreparation: String(Number(o.tempsPreparation)), tempsUnitaire: String(Number(o.tempsUnitaire)), tempsNettoyage: String(Number(o.tempsNettoyage)),
            nbOperateurs: String(o.nbOperateurs), pointDeControle: o.pointDeControle, instructions: o.instructions || '', modeDuree: o.modeDuree || 'MANUEL', nbOfCalcul: String(o.nbOfCalcul || 10),
          })}
            columns={[
              { key: 'n', header: 'N°', width: '55px', render: (o: any) => <b style={{ color: '#4FC3F7' }}>{o.numeroOp}</b> },
              { key: 'l', header: 'Opération', render: (o: any) => <div><div style={{ color: '#C4DCF0' }}>{o.libelle}</div>{o.instructions && <div style={{ ...styles.sous, whiteSpace: 'pre-line' }}>{o.instructions.slice(0, 140)}</div>}</div> },
              { key: 'p', header: 'Poste / machine', width: '200px', render: (o: any) => <span style={{ color: '#5A7A90', fontSize: '0.82rem' }}>{o.posteCharge?.code}{o.machine ? ` · ${o.machine.code}` : ''}</span> },
              { key: 't', header: 'Prép. / unit. / nett.', width: '160px', render: (o: any) => (
                <span style={{ color: '#C4DCF0' }}>{Number(o.tempsPreparation)} / {Number(o.tempsUnitaire)} / {Number(o.tempsNettoyage)} min
                  {o.modeDuree === 'CALCULE' && <Badge variant="accent" style={{ marginLeft: 6 }}>calculé</Badge>}</span>) },
              { key: 'tot', header: `Pour ${fmtQte(q)}`, width: '100px', render: (o: any) => <span style={{ color: '#5A7A90' }}>{fmtQte(Number(o.tempsPreparation) + Number(o.tempsUnitaire) * q + Number(o.tempsNettoyage))} min</span> },
              { key: 'c', header: '', width: '60px', render: (o: any) => o.pointDeControle ? <Badge variant="warning">Contrôle</Badge> : null },
            ]}
          />
          <p style={styles.sous}>Cliquez une opération pour la modifier. Durée « calculée » : le temps unitaire des prochains OF est la moyenne des derniers OF réalisés.</p>

          {op && (
            <Modal title={op.id ? `Opération ${op.numeroOp}` : 'Nouvelle opération'} onClose={() => setOp(null)} width="720px">
              <div style={styles.grille('0.6fr 2fr')}>
                <FormField label="N°"><Input value={op.numeroOp} onChange={setO('numeroOp')} type="number" /></FormField>
                <FormField label="Libellé" required><Input value={op.libelle} onChange={setO('libelle')} placeholder="Tournage, soudure, contrôle…" /></FormField>
              </div>
              <div style={styles.grille('1fr 1fr')}>
                <FormField label="Poste de travail" required><Select value={op.posteChargeId} onChange={v => setOp((o: any) => ({ ...o, posteChargeId: v, machineId: '' }))} options={posteOptions} placeholder="Choisir…" /></FormField>
                <FormField label="Machine"><Select value={op.machineId} onChange={setO('machineId')} options={(machines || []).map((m: any) => ({ value: m.id, label: `${m.code} — ${m.nom}` }))} placeholder="Indifférente" /></FormField>
              </div>
              <div style={styles.grille('1fr 1fr 1fr 1fr')}>
                <FormField label="Préparation (min)"><Input value={op.tempsPreparation} onChange={setO('tempsPreparation')} type="number" /></FormField>
                <FormField label="Temps unitaire (min)"><Input value={op.tempsUnitaire} onChange={setO('tempsUnitaire')} type="number" /></FormField>
                <FormField label="Nettoyage (min)"><Input value={op.tempsNettoyage} onChange={setO('tempsNettoyage')} type="number" /></FormField>
                <FormField label="Opérateurs"><Input value={op.nbOperateurs} onChange={setO('nbOperateurs')} type="number" /></FormField>
              </div>
              <div style={styles.grille('1.4fr 1fr')}>
                <FormField label="Calcul de la durée">
                  <Select value={op.modeDuree} onChange={setO('modeDuree')} options={[{ value: 'MANUEL', label: 'Temps saisis' }, { value: 'CALCULE', label: 'Moyenne des derniers OF réalisés' }]} />
                </FormField>
                {op.modeDuree === 'CALCULE' && <FormField label="Sur les N derniers OF"><Input value={op.nbOfCalcul} onChange={setO('nbOfCalcul')} type="number" /></FormField>}
              </div>
              <FormField label="Instructions pour l'opérateur">
                <textarea value={op.instructions} onChange={e => setO('instructions')(e.target.value)} rows={4}
                  style={{ width: '100%', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(79,195,247,0.15)', borderRadius: '8px', color: '#C4DCF0', padding: '8px', fontFamily: 'inherit', fontSize: '0.85rem' }} />
              </FormField>
              <label style={{ display: 'flex', gap: '8px', alignItems: 'center', color: '#C4DCF0', fontSize: '0.85rem', marginBottom: '12px' }}>
                <input type="checkbox" checked={!!op.pointDeControle} onChange={e => setO('pointDeControle')(e.target.checked)} /> Point de contrôle qualité
              </label>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between' }}>
                <div>{op.id && <Button variant="danger" onClick={() => confirm('Supprimer cette opération ?') && executer(() => api.put(`/gammes/operations/${op.id}/supprimer`), () => setOp(null))}>Supprimer</Button>}</div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <Button variant="ghost" onClick={() => setOp(null)}>Annuler</Button>
                  <Button disabled={!op.libelle || !op.posteChargeId || action.isPending} onClick={enregistrerOp}>Enregistrer</Button>
                </div>
              </div>
            </Modal>
          )}
        </Modal>
      )}

      {nouvelle && (
        <Modal title="Nouvelle gamme" onClose={() => setNouvelle(false)} width="560px">
          <FormField label="Produit" required><ChoixArticle value={form.articleId} onChange={v => setForm(f => ({ ...f, articleId: v }))} /></FormField>
          <div style={styles.grille('1fr 1fr')}>
            <FormField label="Code" required><Input value={form.code} onChange={v => setForm(f => ({ ...f, code: v }))} placeholder="GME-001" /></FormField>
            <FormField label="Version"><Input value={form.version} onChange={v => setForm(f => ({ ...f, version: v }))} placeholder="1.0" /></FormField>
          </div>
          <FormField label="Notes"><Input value={form.notes} onChange={v => setForm(f => ({ ...f, notes: v }))} /></FormField>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => setNouvelle(false)}>Annuler</Button>
            <Button disabled={!form.articleId || !form.code || action.isPending} onClick={() => executer(
              () => api.post('/gammes', { articleId: form.articleId, code: form.code, version: form.version || undefined, notes: form.notes || undefined }).then(r => { setDetailId(r.data.id); return r.data; }),
              () => setNouvelle(false),
            )}>Créer</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
