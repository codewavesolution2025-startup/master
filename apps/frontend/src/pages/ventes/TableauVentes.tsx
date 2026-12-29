import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTableauVentes } from '../../hooks/useVentes';
import { KpiCard, Button } from '../../components/ui';
import { fmtEur, fmtDate, styles } from './commun';

// ═══════════════════════════════════════════════════════════════════════════
// Tableau des ventes : CA, encours, retards de paiement, carnet, devis
// ═══════════════════════════════════════════════════════════════════════════

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const COULEUR = '#4FC3F7';
const k = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} k€` : fmtEur(v, 0));

const carte = { background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(79,195,247,0.08)', borderRadius: '12px', padding: '18px' } as const;

export default function TableauVentesPage() {
  const navigate = useNavigate();
  const { data: t, isLoading } = useTableauVentes();
  const [survol, setSurvol] = useState<number | null>(null);

  if (isLoading || !t) return <div className="page"><div style={{ color: '#3A6278' }}>Chargement…</div></div>;

  const evolution = t.ca.moisPrecedent > 0 ? Math.round(((t.ca.mois - t.ca.moisPrecedent) / t.ca.moisPrecedent) * 100) : null;
  const max = Math.max(1, ...t.serie12Mois.map((m: any) => m.ca));
  const total12 = t.serie12Mois.reduce((s: number, m: any) => s + m.ca, 0);
  const maxClient = Math.max(1, ...t.topClients.map((c: any) => c.ca));
  const iMax = t.serie12Mois.findIndex((m: any) => m.ca === max);

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Tableau des ventes</h1>
          <p className="page-subtitle">Chiffre d'affaires facturé net des avoirs, encours et carnet de commandes</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Button variant="secondary" onClick={() => navigate('/ventes/devis')}>+ Devis</Button>
          <Button onClick={() => navigate('/ventes/commandes')}>+ Commande</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="CA HT du mois" value={k(t.ca.mois)} variant="success" icon="📈" />
        <KpiCard label="CA HT de l'année" value={k(t.ca.annee)} variant="info" icon="📅" />
        <KpiCard label="Encours clients TTC" value={k(t.encours.total)} variant="accent" icon="💶" />
        <KpiCard label="Dont échu" value={k(t.encours.echu)} variant={t.encours.echu > 0 ? 'danger' : 'success'} icon="⏰" />
        <KpiCard label="Carnet de commandes HT" value={k(t.carnet.montantHt)} variant="info" icon="📋" />
        <KpiCard label="Livré non facturé HT" value={k(t.aFacturer.montantHt)} variant={t.aFacturer.montantHt > 0 ? 'warning' : 'neutral'} icon="🧾" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: '16px', marginBottom: '16px' }}>
        {/* CA 12 mois */}
        <div style={carte}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ color: '#C4DCF0', fontWeight: 700 }}>CA HT facturé — 12 derniers mois</div>
            <div style={styles.sous}>
              Total {fmtEur(total12, 0)}
              {evolution !== null && <span style={{ marginLeft: '10px', color: evolution >= 0 ? '#4ADE80' : '#FCA5A5' }}>{evolution >= 0 ? '▲' : '▼'} {Math.abs(evolution)} % vs mois précédent</span>}
            </div>
          </div>
          <div style={{ position: 'relative', height: '200px', display: 'flex', alignItems: 'flex-end', gap: '2px', marginTop: '18px', borderBottom: '1px solid rgba(79,195,247,0.15)' }}>
            {t.serie12Mois.map((m: any, i: number) => {
              const h = m.ca > 0 ? Math.max(3, (m.ca / max) * 180) : 0;
              const [a, mm] = m.mois.split('-');
              return (
                <div key={m.mois} onMouseEnter={() => setSurvol(i)} onMouseLeave={() => setSurvol(null)}
                  style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', position: 'relative', cursor: 'default' }}>
                  {(survol === i || (survol === null && (i === iMax || i === 11) && m.ca > 0)) && (
                    <div style={{ position: 'absolute', bottom: h + 6, whiteSpace: 'nowrap', fontSize: '0.72rem', color: '#C4DCF0',
                      background: survol === i ? '#0B1A2A' : 'transparent', border: survol === i ? '1px solid rgba(79,195,247,0.3)' : 'none',
                      borderRadius: '6px', padding: survol === i ? '4px 8px' : 0, zIndex: 1 }}>
                      {survol === i ? `${MOIS[Number(mm) - 1]} ${a} : ${fmtEur(m.ca, 0)}` : k(m.ca)}
                    </div>
                  )}
                  <div style={{ width: '70%', maxWidth: '34px', height: h, background: COULEUR, opacity: survol === null || survol === i ? 1 : 0.45, borderRadius: '4px 4px 0 0' }} />
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: '2px', marginTop: '6px' }}>
            {t.serie12Mois.map((m: any) => (
              <div key={m.mois} style={{ flex: 1, textAlign: 'center', fontSize: '0.68rem', color: '#3A6278' }}>{MOIS[Number(m.mois.slice(5)) - 1]}</div>
            ))}
          </div>
        </div>

        {/* Devis */}
        <div style={carte}>
          <div style={{ color: '#C4DCF0', fontWeight: 700, marginBottom: '14px' }}>Devis</div>
          <div style={{ display: 'grid', gap: '14px' }}>
            <div>
              <div style={styles.sous}>En attente de réponse</div>
              <div style={{ color: '#C4DCF0', fontSize: '1.4rem', fontWeight: 800 }}>{t.devis.enAttente} <span style={{ fontSize: '0.9rem', color: '#5A7A90', fontWeight: 600 }}>· {fmtEur(t.devis.montantEnAttente, 0)} HT</span></div>
            </div>
            <div>
              <div style={styles.sous}>Taux de transformation (12 mois)</div>
              <div style={{ color: '#C4DCF0', fontSize: '1.4rem', fontWeight: 800 }}>{t.devis.tauxTransformation == null ? '—' : `${t.devis.tauxTransformation.toLocaleString('fr-FR')} %`}</div>
              {t.devis.tauxTransformation != null && (
                <div style={{ height: '6px', background: 'rgba(79,195,247,0.1)', borderRadius: '3px', marginTop: '6px', overflow: 'hidden' }}>
                  <div style={{ width: `${t.devis.tauxTransformation}%`, height: '100%', background: COULEUR }} />
                </div>
              )}
            </div>
            <div>
              <div style={styles.sous}>Commandes en cours</div>
              <div style={{ color: '#C4DCF0', fontSize: '1.4rem', fontWeight: 800 }}>{t.carnet.nb}</div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/ventes/devis')}>Voir les devis</Button>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '16px' }}>
        {/* Top clients */}
        <div style={carte}>
          <div style={{ color: '#C4DCF0', fontWeight: 700, marginBottom: '14px' }}>Meilleurs clients — CA HT 12 mois</div>
          {t.topClients.length === 0 && <div style={styles.sous}>Aucune facture émise sur la période</div>}
          {t.topClients.map((c: any) => (
            <div key={c.id} style={{ marginBottom: '10px' }} title={`${c.raisonSociale} : ${fmtEur(c.ca)}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', marginBottom: '4px' }}>
                <span style={{ color: '#C4DCF0' }}>{c.raisonSociale}</span>
                <span style={{ color: '#94A3B8', fontWeight: 600 }}>{fmtEur(c.ca, 0)}</span>
              </div>
              <div style={{ height: '8px', background: 'rgba(79,195,247,0.08)', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: `${(c.ca / maxClient) * 100}%`, height: '100%', background: COULEUR, borderRadius: '0 4px 4px 0' }} />
              </div>
            </div>
          ))}
        </div>

        {/* Retards */}
        <div style={carte}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px' }}>
            <div style={{ color: '#C4DCF0', fontWeight: 700 }}>Factures en retard de paiement</div>
            {t.encours.nbRetard > 0 && <span style={{ color: '#FCA5A5', fontSize: '0.82rem', fontWeight: 700 }}>⚠ {t.encours.nbRetard}</span>}
          </div>
          {t.retards.length === 0 && <div style={{ color: '#4ADE80', fontSize: '0.85rem' }}>✓ Aucun retard</div>}
          {t.retards.map((r: any) => (
            <div key={r.id} onClick={() => navigate(`/ventes/factures?id=${r.id}`)}
              style={{ display: 'grid', gridTemplateColumns: '120px 1fr auto', gap: '8px', padding: '7px 0', borderBottom: '1px solid rgba(79,195,247,0.06)', cursor: 'pointer', alignItems: 'center' }}>
              <span style={styles.ref}>{r.reference}</span>
              <span style={{ color: '#C4DCF0', fontSize: '0.84rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.client}<span style={styles.sous}> · échue le {fmtDate(r.dateEcheance)} ({r.jours} j)</span>
              </span>
              <b style={{ color: '#FCA5A5', fontSize: '0.85rem' }}>{fmtEur(r.reste, 0)}</b>
            </div>
          ))}
          {t.retards.length > 0 && <div style={{ marginTop: '10px' }}><Button variant="ghost" size="sm" onClick={() => navigate('/ventes/factures?onglet=retard')}>Toutes les factures en retard</Button></div>}
        </div>
      </div>
    </div>
  );
}
