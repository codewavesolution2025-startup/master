import { Badge } from './ui';

// ═══════════════════════════════════════════════════════════════════════════
// Affichage commun des articles : type (produit fini, semi-fini…), rôle, couleur
// ═══════════════════════════════════════════════════════════════════════════

export const TYPES_ARTICLE: Record<string, { label: string; court: string; variant: any; aide: string }> = {
  PF: { label: 'Produit fini', court: 'PF', variant: 'success', aide: 'Fabriqué et vendu au client' },
  SF: { label: 'Semi-fini', court: 'SF', variant: 'accent', aide: 'Fabriqué, consommé dans un autre produit — non vendu' },
  MP: { label: 'Matière première', court: 'MP', variant: 'info', aide: 'Achetée, consommée en fabrication' },
  EMBALLAGE: { label: 'Emballage', court: 'EMB', variant: 'neutral', aide: 'Acheté, consommé au conditionnement' },
  CONSOMMABLE: { label: 'Consommable', court: 'CONS', variant: 'warning', aide: 'Acheté, consommé sans suivi par OF' },
};

export const OPTIONS_TYPES = Object.entries(TYPES_ARTICLE).map(([value, t]) => ({ value, label: t.label }));

/** Type d'article en clair (Produit fini / Semi-fini …) */
export function BadgeType({ type, court }: { type?: string; court?: boolean }) {
  if (!type) return null;
  const t = TYPES_ARTICLE[type];
  return <Badge variant={t?.variant || 'neutral'}>{court ? t?.court ?? type : t?.label ?? type}</Badge>;
}

/** Pastille de couleur (avec libellé facultatif) */
export function Pastille({ couleur, libelle, taille = 12 }: { couleur?: { hex?: string; libelle?: string; codeRal?: string | null } | null; libelle?: boolean; taille?: number }) {
  if (!couleur?.hex) return null;
  return (
    <span title={`${couleur.libelle ?? ''}${couleur.codeRal ? ` — ${couleur.codeRal}` : ''}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, verticalAlign: 'middle' }}>
      <span style={{ width: taille, height: taille, borderRadius: '50%', background: couleur.hex, border: '1px solid rgba(255,255,255,0.35)', boxShadow: '0 0 0 1px rgba(0,0,0,0.3)', flexShrink: 0 }} />
      {libelle && <span style={{ color: '#C4DCF0', fontSize: '0.8rem' }}>{couleur.libelle}</span>}
    </span>
  );
}

/** Rôles : vendu / acheté / fabriqué */
export function RolesArticle({ a }: { a: any }) {
  const r: [boolean, string, string][] = [[a?.vendable, 'Vendu', '#4ADE80'], [a?.fabrique, 'Fabriqué', '#A78BFA'], [a?.achetable, 'Acheté', '#4FC3F7']];
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
      {r.filter(x => x[0]).map(([, l, c]) => (
        <span key={l} style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 6px', borderRadius: 4, color: c, border: `1px solid ${c}55` }}>{l}</span>
      ))}
    </span>
  );
}

/** Libellé d'option de liste : référence — désignation · type (· couleur) */
export const libelleArticle = (a: any) =>
  `${a.reference} — ${a.designation}${a.type ? ` · ${TYPES_ARTICLE[a.type]?.court ?? a.type}` : ''}${a.nbVariantes ? ` · modèle (${a.nbVariantes} couleurs)` : ''}`;
