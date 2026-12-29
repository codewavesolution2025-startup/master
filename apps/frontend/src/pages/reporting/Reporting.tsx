import { useState } from 'react';
import {
  useKpisDirecteur, useEcartsConsommation, useClassementFournisseurs,
} from '../../hooks/useQualiteExpeditions';
import { useTrsReel } from '../../hooks/useArrets';
import { KpiCard, Table, Badge, Select } from '../../components/ui';

// ── Dashboard Directeur ───────────────────────────────────────────────────────
export function DashboardDirecteurPage() {
  const { data: kpis, isLoading } = useKpisDirecteur();

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard Directeur</h1>
          <p className="page-subtitle">
            KPIs temps réel — {kpis?.periode || new Date().toISOString().slice(0, 7)}
          </p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '16px', marginBottom: '32px' }}>
        <KpiCard
          label="Valeur stock totale"
          value={isLoading ? '…' : new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', notation: 'compact' }).format(kpis?.valeurTotaleStock || 0)}
          variant="info" icon="💰"
        />
        <KpiCard
          label="Taux de service"
          value={isLoading ? '…' : `${(kpis?.tauxServiceClient || 0).toFixed(1)}`}
          unit="%"
          variant={kpis?.tauxServiceClient >= 95 ? 'success' : kpis?.tauxServiceClient >= 85 ? 'warning' : 'danger'}
          icon="🚚"
        />
        <KpiCard
          label="Taux rebut"
          value={isLoading ? '…' : `${(kpis?.tauxRebutProduction || 0).toFixed(2)}`}
          unit="%"
          variant={kpis?.tauxRebutProduction <= 2 ? 'success' : kpis?.tauxRebutProduction <= 5 ? 'warning' : 'danger'}
          icon="♻️"
        />
        <KpiCard
          label="OF ce mois"
          value={isLoading ? '…' : `${kpis?.ofTermines || 0}/${kpis?.ofPlanifies || 0}`}
          variant={kpis?.ratioOf >= 90 ? 'success' : 'warning'}
          icon="🏭"
        />
        <KpiCard
          label="NC ouvertes"
          value={isLoading ? '…' : kpis?.nbNcOuvertes || 0}
          variant={kpis?.nbNcOuvertes === 0 ? 'success' : kpis?.nbNcOuvertes <= 5 ? 'warning' : 'danger'}
          icon="⚠️"
        />
        <KpiCard
          label="Ruptures"
          value={isLoading ? '…' : kpis?.nbArticlesRupture || 0}
          variant={kpis?.nbArticlesRupture === 0 ? 'success' : 'danger'}
          icon="🚨"
        />
        <KpiCard
          label="Sous stock mini"
          value={isLoading ? '…' : kpis?.nbArticlesSousMini || 0}
          variant={kpis?.nbArticlesSousMini === 0 ? 'success' : 'warning'}
          icon="📉"
        />
      </div>

      {/* Liens rapides */}
      <h3 style={{ color: '#5A7A90', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
        Accès rapides
      </h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px' }}>
        {[
          { label: 'Alertes stock', path: '/stock/alertes', icon: '🚨' },
          { label: 'Commandes achat', path: '/achats/commandes', icon: '📋' },
          { label: 'Ordres de fab.', path: '/production/ordres', icon: '🏭' },
          { label: 'Non-conformités', path: '/qualite/nc', icon: '⚠️' },
          { label: 'Ventes', path: '/ventes/tableau', icon: '🚚' },
          { label: 'TRS Postes', path: '/reporting/trs', icon: '📊' },
        ].map(link => (
          <a key={link.path} href={link.path} style={{
            display: 'flex', alignItems: 'center', gap: '10px', padding: '14px',
            background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(79,195,247,0.08)',
            borderRadius: '10px', textDecoration: 'none', transition: 'all 0.15s',
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = 'rgba(79,195,247,0.25)'; }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'rgba(79,195,247,0.08)'; }}
          >
            <span style={{ fontSize: '1.3rem' }}>{link.icon}</span>
            <span style={{ color: '#C4DCF0', fontWeight: 600, fontSize: '0.85rem' }}>{link.label}</span>
          </a>
        ))}
      </div>
    </div>
  );
}

// ── TRS Postes ────────────────────────────────────────────────────────────────
export function TrsPage() {
  const [periode, setPeriode] = useState(30);
  const { data, isLoading } = useTrsReel(periode);
  const g = data?.global;
  const couleur = (v: number, cible = 85) => (v >= cible ? '#4ADE80' : v >= cible - 15 ? '#FCD34D' : '#FCA5A5');
  const variant = (v: number) => (v >= 85 ? 'success' : v >= 70 ? 'warning' : 'danger');
  const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')}` : `${Math.round(m)} min`);

  const Jauge = ({ v, cible }: { v: number; cible?: number }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <div style={{ width: '70px', height: '8px', background: 'rgba(255,255,255,0.06)', borderRadius: '4px', overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, v)}%`, height: '100%', background: couleur(v, cible), borderRadius: '4px' }} />
      </div>
      <span style={{ color: couleur(v, cible), fontWeight: 700, fontSize: '0.85rem' }}>{v.toFixed(1)}%</span>
    </div>
  );

  const motifs: any[] = data?.motifs || [];
  const maxMotif = Math.max(1, ...motifs.map(m => m.dureeMin));

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">TRS réel par poste de charge</h1>
          <p className="page-subtitle">TRS = disponibilité × performance × qualité</p>
        </div>
        <Select value={String(periode)} onChange={v => setPeriode(Number(v))} options={[
          { value: '7', label: '7 jours' },
          { value: '30', label: '30 jours' },
          { value: '90', label: '90 jours' },
        ]} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="TRS global" value={g ? `${g.trs.toFixed(1)}` : '—'} unit="%" variant={g ? variant(g.trs) : 'neutral'} icon="⚙️" />
        <KpiCard label="Disponibilité" value={g ? `${g.disponibilite.toFixed(1)}` : '—'} unit="%" variant="info" icon="⏱" />
        <KpiCard label="Performance" value={g ? `${g.performance.toFixed(1)}` : '—'} unit="%" variant="accent" icon="🚀" />
        <KpiCard label="Qualité" value={g && g.qualite !== null ? `${g.qualite.toFixed(1)}` : '—'} unit="%" variant="success" icon="✅" />
        <KpiCard label="Temps d'arrêt" value={g ? fmtMin(g.arretMin) : '—'} variant="danger" icon="⛔" />
      </div>

      <Table
        loading={isLoading}
        data={data?.postes || []}
        emptyText="Aucun poste actif"
        columns={[
          { key: 'code', header: 'Poste', width: '200px',
            render: (r: any) => (
              <div>
                <div style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{r.code}</div>
                <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{r.libelle}</div>
              </div>
            )},
          { key: 'trs', header: 'TRS', width: '150px', render: (r: any) => <Jauge v={r.trs} cible={r.cible} /> },
          { key: 'cible', header: 'Cible', width: '70px', render: (r: any) => <span style={{ color: '#3A6278' }}>{r.cible.toFixed(0)}%</span> },
          { key: 'disponibilite', header: 'Dispo.', width: '90px', render: (r: any) => <span style={{ color: '#C4DCF0' }}>{r.disponibilite.toFixed(1)}%</span> },
          { key: 'performance', header: 'Perf.', width: '90px', render: (r: any) => <span style={{ color: '#C4DCF0' }}>{r.performance.toFixed(1)}%</span> },
          { key: 'qualite', header: 'Qualité', width: '90px', render: (r: any) => <span style={{ color: '#C4DCF0' }}>{r.qualite === null ? '—' : `${r.qualite.toFixed(1)}%`}</span> },
          { key: 'temps', header: 'Ouverture / arrêts', width: '160px',
            render: (r: any) => <span style={{ color: '#5A7A90', fontSize: '0.8rem' }}>
              {fmtMin(r.ouvertureMin)} / <span style={{ color: r.arretMin ? '#FCA5A5' : '#3A6278' }}>{fmtMin(r.arretMin)}</span>
              {r.nbArrets ? ` (${r.nbArrets})` : ''}
            </span> },
          { key: 'pieces', header: 'Bonnes / rebut', width: '120px',
            render: (r: any) => <span><span style={{ color: '#4ADE80' }}>{r.bonnes}</span><span style={{ color: '#3A6278' }}> / </span><span style={{ color: r.rebut ? '#FCA5A5' : '#3A6278' }}>{r.rebut}</span></span> },
        ]}
      />

      <div style={{ marginTop: '24px' }}>
        <h2 style={{ fontSize: '0.95rem', color: '#C4DCF0', margin: '0 0 12px' }}>Arrêts par motif (Pareto)</h2>
        {motifs.length === 0 ? (
          <div style={{ color: '#3A6278', fontSize: '0.85rem' }}>Aucun arrêt déclaré sur la période — voir Production › Arrêts machine.</div>
        ) : (
          <div style={{ display: 'grid', gap: '8px', maxWidth: '720px' }}>
            {motifs.map((m: any) => (
              <div key={m.code} style={{ display: 'grid', gridTemplateColumns: '200px 1fr 110px', alignItems: 'center', gap: '12px' }}>
                <span style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>{m.libelle}</span>
                <div style={{ height: '10px', background: 'rgba(255,255,255,0.04)', borderRadius: '5px', overflow: 'hidden' }}>
                  <div style={{ width: `${(m.dureeMin / maxMotif) * 100}%`, height: '100%', background: '#FCA5A5', borderRadius: '5px' }} />
                </div>
                <span style={{ color: '#5A7A90', fontSize: '0.8rem', textAlign: 'right' }}>{fmtMin(m.dureeMin)} · {m.nb}×</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <p style={{ color: '#2D4A5E', fontSize: '0.75rem', marginTop: '20px', maxWidth: '760px' }}>
        Ouverture : calendrier du poste s'il est défini, sinon capacité h/jour × jours ouvrés (lundi-vendredi).
        Performance : quantités déclarées × temps unitaire de la gamme, rapportées au temps de fonctionnement.
      </p>
    </div>
  );
}

// ── Écarts consommation + Classement fournisseurs ─────────────────────────────
export function EcartsReportingPage() {
  const { data: ecarts, isLoading } = useEcartsConsommation();
  const { data: fournisseurs } = useClassementFournisseurs();

  const NIVEAU_VARIANTS: Record<string, any> = {
    PREFERE: 'success', STANDARD: 'info', SURVEILLANCE: 'warning', BLOQUE: 'danger',
  };

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Rapports analytiques</h1>
          <p className="page-subtitle">Écarts consommation MP + Classement fournisseurs</p>
        </div>
      </div>

      <h3 style={{ color: '#5A7A90', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
        Écarts consommation MP — ce mois
      </h3>
      <Table
        loading={isLoading}
        data={ecarts || []}
        emptyText="Aucun écart ce mois"
        columns={[
          { key: 'of_reference', header: 'OF', width: '160px',
            render: (r: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{r.of_reference}</span> },
          { key: 'pf_reference', header: 'Produit fini',
            render: (r: any) => <span style={{ color: '#C4DCF0' }}>{r.pf_reference} — {r.pf_designation}</span> },
          { key: 'ecart_pct', header: 'Écart %', width: '90px',
            render: (r: any) => {
              const v = Number(r.ecart_pct || 0);
              return <span style={{ color: Math.abs(v) > 10 ? '#FCA5A5' : Math.abs(v) > 5 ? '#FCD34D' : '#4ADE80', fontWeight: 700 }}>
                {v > 0 ? '+' : ''}{v.toFixed(1)}%
              </span>;
            }},
          { key: 'ecart_valeur_eur', header: 'Écart (€)', width: '110px',
            render: (r: any) => <span style={{ color: '#FCD34D', fontWeight: 600 }}>{Number(r.ecart_valeur_eur || 0).toFixed(2)} €</span> },
        ]}
      />

      <h3 style={{ color: '#5A7A90', fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '24px 0 12px' }}>
        Classement fournisseurs par score qualité
      </h3>
      <Table
        data={fournisseurs || []}
        emptyText="Aucun fournisseur"
        columns={[
          { key: 'code', header: 'Code', width: '110px',
            render: (r: any) => <span style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.82rem' }}>{r.code}</span> },
          { key: 'raison_sociale', header: 'Fournisseur' },
          { key: 'score_qualite', header: 'Score', width: '140px',
            render: (r: any) => {
              const v = Number(r.score_qualite || 0);
              const color = v >= 90 ? '#4ADE80' : v >= 70 ? '#4FC3F7' : v >= 50 ? '#FCD34D' : '#FCA5A5';
              return (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '60px', height: '6px', background: 'rgba(255,255,255,0.06)', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(100, v)}%`, height: '100%', background: color, borderRadius: '3px' }} />
                  </div>
                  <span style={{ color, fontWeight: 700 }}>{v.toFixed(0)}</span>
                </div>
              );
            }},
          { key: 'niveau', header: 'Niveau', width: '120px',
            render: (r: any) => <Badge variant={NIVEAU_VARIANTS[r.niveau] || 'neutral'}>{r.niveau}</Badge> },
          { key: 'statut', header: 'Statut', width: '90px',
            render: (r: any) => <Badge variant={r.statut === 'ACTIF' ? 'success' : 'neutral'}>{r.statut}</Badge> },
        ]}
      />
    </div>
  );
}
