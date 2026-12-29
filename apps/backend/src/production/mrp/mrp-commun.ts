import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

// ═══════════════════════════════════════════════════════════════════════════
// Règles communes MRP : nomenclature par défaut, éclatement (kits),
// disponibilité des composants, coût d'un article
// ═══════════════════════════════════════════════════════════════════════════

export const arrondi = (v: number, d = 4) => Math.round((v + Number.EPSILON) * 10 ** d) / 10 ** d;

export interface BesoinComposant {
  articleId: string;
  ligneNomenclatureId: string | null;
  operationGammeId: string | null;
  sequence: number;
  quantite: number;
}

@Injectable()
export class MrpCommunService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Nomenclature proposée : active, en vigueur, plus petite séquence puis version la plus récente.
   * Variante de couleur sans nomenclature propre : celle de son modèle.
   */
  async nomenclatureParDefaut(articleId: string, em: EntityManager = this.dataSource.manager, types?: string[]) {
    const [n] = await em.query(`
      SELECT v.id, v.type, v.quantite_base, v.gamme_id, v.consommation, (v.article_id <> $1) AS du_modele
      FROM versions_nomenclature v
      WHERE (v.article_id = $1 OR v.article_id = (SELECT modele_id FROM articles WHERE id = $1))
        AND v.statut = 'VALIDEE'
        AND (v.date_debut IS NULL OR v.date_debut <= CURRENT_DATE)
        AND (v.date_fin IS NULL OR v.date_fin >= CURRENT_DATE)
        AND ($2::text[] IS NULL OR v.type = ANY($2::text[]))
      ORDER BY (v.article_id = $1) DESC, v.sequence, v.version DESC LIMIT 1
    `, [articleId, types ?? null]);
    return n ?? null;
  }

  /** Couleur de l'article produit : mélange-maître et dosage (null si pas de colorant) */
  async colorant(articleId: string, em: EntityManager = this.dataSource.manager) {
    const [c] = await em.query(`
      SELECT c.id, c.code, c.libelle, c.masterbatch_id, c.dosage_pct
      FROM articles a JOIN couleurs c ON c.id = a.couleur_id WHERE a.id = $1
    `, [articleId]);
    return c ?? null;
  }

  /**
   * Composants nécessaires pour fabriquer `quantite` avec la nomenclature :
   * quantité × (qté ligne avec perte) / qté de base ; un composant qui a une nomenclature
   * de type KIT est remplacé par ses propres composants (sur 5 niveaux au plus).
   */
  async eclater(nomenclatureId: string, quantite: number, em: EntityManager = this.dataSource.manager, profondeur = 0, produitId?: string): Promise<BesoinComposant[]> {
    const [bom] = await em.query('SELECT id, quantite_base FROM versions_nomenclature WHERE id = $1', [nomenclatureId]);
    if (!bom) throw new NotFoundException('Nomenclature introuvable');
    const lignes: any[] = await em.query(`
      SELECT id, composant_id, qte_avec_perte, operation_id, sequence, a_colorer
      FROM nomenclatures
      WHERE version_id = $1 AND actif AND (date_fin IS NULL OR date_fin >= CURRENT_DATE)
      ORDER BY sequence, id
    `, [nomenclatureId]);

    const facteur = quantite / Number(bom.quantite_base);
    const res: BesoinComposant[] = [];
    for (const l of lignes) {
      const besoin = Number(l.qte_avec_perte) * facteur;
      const kit = profondeur < 5 ? await this.nomenclatureParDefaut(l.composant_id, em, ['KIT']) : null;
      if (kit) {
        const sous = await this.eclater(kit.id, besoin, em, profondeur + 1);
        // Les composants du kit sont consommés à l'opération de la ligne du kit
        res.push(...sous.map((s) => ({ ...s, operationGammeId: l.operation_id ?? s.operationGammeId, sequence: l.sequence })));
      } else {
        res.push({
          articleId: l.composant_id, ligneNomenclatureId: l.id, operationGammeId: l.operation_id,
          sequence: l.sequence, quantite: arrondi(besoin),
        });
      }
    }

    // Plasturgie : mélange-maître de la couleur produite = matière à colorer × dosage
    const aColorer = lignes.filter((l) => l.a_colorer);
    if (produitId && profondeur === 0 && aColorer.length) {
      const c = await this.colorant(produitId, em);
      if (c?.masterbatch_id && Number(c.dosage_pct) > 0) {
        const matiere = aColorer.reduce((t, l) => t + Number(l.qte_avec_perte) * facteur, 0);
        res.push({
          articleId: c.masterbatch_id, ligneNomenclatureId: null, operationGammeId: aColorer[0].operation_id,
          sequence: Number(aColorer[0].sequence) + 1, quantite: arrondi(matiere * Number(c.dosage_pct) / 100),
        });
      }
    }
    return res;
  }

  /**
   * Disponibilité des composants d'un OF sur son site :
   * stock physique (hors réservations) − quantités réservées par les autres OF actifs.
   */
  async disponibiliteComposants(ofId: string, em: EntityManager = this.dataSource.manager) {
    const lignes: any[] = await em.query(`
      WITH o AS (SELECT id, site_id FROM ordres_fabrication WHERE id = $1)
      SELECT c.id, c.article_id, c.qte_prevue, c.qte_reservee, c.qte_consommee, c.operation_gamme_id,
             COALESCE((SELECT SUM(m.quantite * m.sens) FROM mouvements_stock m, o
                       WHERE m.article_id = c.article_id AND m.site_id = o.site_id
                         AND m.type_mouvement <> 'RESERVATION'), 0) AS physique,
             COALESCE((SELECT SUM(x.qte_reservee) FROM of_composants x
                       JOIN ordres_fabrication ox ON ox.id = x.of_id, o
                       WHERE x.article_id = c.article_id AND ox.site_id = o.site_id AND ox.id <> o.id
                         AND ox.statut NOT IN ('CLOS','ANNULE')), 0) AS reserve_autres
      FROM of_composants c WHERE c.of_id = $1
    `, [ofId]);
    return lignes.map((l) => {
      const besoin = Math.max(0, Number(l.qte_prevue) - Number(l.qte_consommee));
      const dispo = Math.max(0, Number(l.physique) - Number(l.reserve_autres));
      const reserve = Number(l.qte_reservee);
      const statut = besoin <= 1e-9 ? 'CONSOMME'
        : reserve + 1e-9 >= besoin ? 'RESERVE'
        : dispo + 1e-9 >= besoin ? 'DISPONIBLE'
        : dispo > 0 ? 'PARTIEL' : 'INDISPONIBLE';
      return { id: l.id, articleId: l.article_id, operationGammeId: l.operation_gamme_id, besoin: arrondi(besoin), disponible: arrondi(dispo), reserve, statut };
    });
  }

  /** Coût unitaire d'un article : CUMP s'il est connu, sinon prix d'achat standard */
  async coutUnitaire(articleId: string, em: EntityManager = this.dataSource.manager) {
    const [a] = await em.query('SELECT cump, prix_achat_std FROM articles WHERE id = $1', [articleId]);
    if (!a) return 0;
    return Number(a.cump) > 0 ? Number(a.cump) : Number(a.prix_achat_std || 0);
  }

  /** Numéro suivant continu (OF-2026-00001…) */
  async prochainNumero(em: EntityManager, type: string) {
    const [r] = await em.query('SELECT fn_prochain_numero($1) AS n', [type]);
    return r.n as string;
  }
}
