import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

// ═══════════════════════════════════════════════════════════════════════════
// Règles communes aux documents de vente : montants, prix proposé, numérotation
// ═══════════════════════════════════════════════════════════════════════════

/** Libellés des statuts pour les messages d'erreur */
const LIBELLES: Record<string, string> = {
  BROUILLON: 'brouillon', ENVOYE: 'envoyé', ACCEPTE: 'accepté', REFUSE: 'refusé', EXPIRE: 'expiré', TRANSFORME: 'transformé en commande',
  RECUE: 'reçue', VALIDEE: 'validée', PLANIFIEE: 'planifiée', EN_PREPARATION: 'en préparation', PREPAREE: 'préparée',
  PARTIELLEMENT_EXPEDIEE: 'partiellement expédiée', EXPEDIEE: 'expédiée', LIVREE: 'livrée', FACTUREE: 'facturée',
  CLOSE: 'close', ANNULEE: 'annulée',
};
export const libelleStatut = (s: string) => LIBELLES[s] ?? s.toLowerCase();

export const arrondi2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Montant HT d'une ligne : quantité × prix × (1 − remise) arrondi au centime */
export const montantLigneHt = (quantite: number, prixUnitaire: number, remisePct = 0) =>
  arrondi2(Number(quantite) * Number(prixUnitaire) * (1 - Number(remisePct || 0) / 100));

export interface LigneMontant { quantite: number; prixUnitaire: number; remisePct?: number; tauxTva: number }

/**
 * Totaux d'un document : la TVA est calculée par taux sur le total HT de ce taux
 * (et non ligne par ligne), comme sur une facture française.
 */
export function totauxDocument(lignes: LigneMontant[]) {
  const parTaux = new Map<number, number>();
  let ht = 0;
  for (const l of lignes) {
    const m = montantLigneHt(l.quantite, l.prixUnitaire, l.remisePct);
    ht += m;
    const t = Number(l.tauxTva || 0);
    parTaux.set(t, (parTaux.get(t) || 0) + m);
  }
  const ventilation = [...parTaux.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([taux, base]) => ({ taux, base: arrondi2(base), tva: arrondi2(base * taux / 100) }));
  const tva = arrondi2(ventilation.reduce((s, v) => s + v.tva, 0));
  ht = arrondi2(ht);
  return { ht, tva, ttc: arrondi2(ht + tva), ventilation };
}

/** Date du jour (fuseau du serveur) au format AAAA-MM-JJ */
export const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const ajouterJours = (date: string, jours: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + jours);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

@Injectable()
export class VentesCommunService {
  constructor(private readonly dataSource: DataSource) {}

  /** Numéro suivant, continu par type et par année : DV-2026-00001, CC-…, BL-…, FA-…, AV-… */
  async prochainNumero(em: EntityManager, type: 'DV' | 'CC' | 'BL' | 'FA' | 'AV', date?: string): Promise<string> {
    const [r] = await em.query('SELECT fn_prochain_numero($1, $2::date) AS numero', [type, date ?? aujourdhui()]);
    return r.numero;
  }

  /**
   * Prix proposé pour un article et un client :
   *  1. tarif du client (quantité minimale atteinte, en vigueur) ;
   *  2. sinon tarif général par quantité ;
   *  3. sinon prix de vente de l'article, avec la remise du client.
   * TVA : taux de l'article, 0 si le client est exonéré.
   */
  /**
   * Seuls les articles « vendables » se vendent (par défaut les produits finis) ;
   * un modèle décliné en couleurs ne se vend pas : on vend une variante (couleur).
   */
  async verifierVendable(articleId: string, em: EntityManager = this.dataSource.manager) {
    const [a] = await em.query(`
      SELECT reference, vendable, type::text AS type,
             EXISTS (SELECT 1 FROM articles v WHERE v.modele_id = articles.id) AS a_variantes
      FROM articles WHERE id = $1`, [articleId]);
    if (!a) throw new NotFoundException('Article introuvable');
    if (a.a_variantes) throw new BadRequestException(`${a.reference} est décliné en couleurs : choisissez la variante (couleur) vendue`);
    if (!a.vendable) {
      throw new BadRequestException(`${a.reference} n'est pas vendable (${a.type === 'SF' ? 'semi-fini' : a.type === 'MP' ? 'matière première' : a.type.toLowerCase()}) — cochez « Vendable » sur la fiche article s'il doit être vendu`);
    }
  }

  async prixPropose(articleId: string, clientId?: string | null, quantite = 1, em: EntityManager = this.dataSource.manager) {
    const [article] = await em.query(
      'SELECT id, reference, designation, prix_vente, taux_tva FROM articles WHERE id = $1', [articleId]);
    if (!article) throw new NotFoundException('Article introuvable');
    const client = clientId
      ? (await em.query('SELECT id, remise_pct, exonere_tva FROM clients WHERE id = $1', [clientId]))[0]
      : null;
    if (clientId && !client) throw new NotFoundException('Client introuvable');

    const tauxTva = client?.exonere_tva ? 0 : Number(article.taux_tva);
    const remiseClient = Number(client?.remise_pct || 0);

    const tarifs: any[] = await em.query(`
      SELECT id, client_id, quantite_min, prix_unitaire, remise_pct
      FROM tarifs_clients
      WHERE article_id = $1 AND actif
        AND (client_id = $2 OR client_id IS NULL)
        AND quantite_min <= $3
        AND (date_debut IS NULL OR date_debut <= CURRENT_DATE)
        AND (date_fin IS NULL OR date_fin >= CURRENT_DATE)
      ORDER BY (client_id IS NOT NULL) DESC, quantite_min DESC
      LIMIT 1
    `, [articleId, clientId ?? null, quantite]);
    const t = tarifs[0];

    if (t) {
      const specifique = !!t.client_id;
      const remise = Number(t.remise_pct) > 0 ? Number(t.remise_pct) : (specifique ? 0 : remiseClient);
      return {
        prixUnitaire: Number(t.prix_unitaire), remisePct: remise, tauxTva,
        source: specifique ? 'TARIF_CLIENT' : 'TARIF_GENERAL', tarifId: t.id,
        designation: article.designation,
      };
    }
    return {
      prixUnitaire: Number(article.prix_vente), remisePct: remiseClient, tauxTva,
      source: 'ARTICLE', tarifId: null, designation: article.designation,
    };
  }
}
