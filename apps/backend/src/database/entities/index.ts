// ═══════════════════════════════════════════════════════════════════════════
// BARREL — Export de toutes les entities TypeORM
// ═══════════════════════════════════════════════════════════════════════════

export * from './enums';

// ── Référentiels ─────────────────────────────────────────────────────────────
export { Site, Emplacement }                from './site.entity';
export { FamilleArticle, Article, Couleur } from './article.entity';
export {
  Fournisseur, FournisseurContact,
  CatalogueFournisseur, PalierPrix, Client,
}                                           from './fournisseur.entity';

// ── Alignement MCD ───────────────────────────────────────────────────────────
export { Unite, ConversionUnite }           from './unite.entity';
export {
  Atelier, TypeMachine, Machine,
  CalendrierPoste, Fermeture,
}                                           from './ressource.entity';
export {
  VersionNomenclature, Motif,
  OfOperation, ArretProduction,
}                                           from './suivi-production.entity';
export { PlanMaintenance, InterventionMaintenance } from './maintenance.entity';
export { Magasin, TYPES_MAGASIN }             from './magasin.entity';
export type { TypeMagasin }                 from './magasin.entity';
export { ConnexionMachine, EvenementMachine, PROTOCOLES_MACHINE, ETATS_AUTOMATE } from './connexion-machine.entity';
export type { ProtocoleMachine, EtatAutomate, TypeEvenementMachine } from './connexion-machine.entity';
export { NomenclatureSousProduit, OfComposant, OfSousProduit } from './fabrication.entity';
export { ParametresSociete, TarifClient, Devis, LigneDevis, Facture, LigneFacture, Reglement, STATUTS_DEVIS, STATUTS_FACTURE, MODES_REGLEMENT } from './vente.entity';
export type { StatutDevis, StatutFacture, TypeFacture, ModeReglement } from './vente.entity';

// ── Stocks ───────────────────────────────────────────────────────────────────
export { Lot, MouvementStock }              from './stock.entity';

// ── Achats ───────────────────────────────────────────────────────────────────
export {
  DemandeAchat, CommandeAchat,
  LigneCommandeAchat, Reception, LigneReception,
}                                           from './achat.entity';

// ── Production ───────────────────────────────────────────────────────────────
export {
  PosteCharge, Gamme, OperationGamme,
  Nomenclature, OrdreFabrication,
  DeclarationProduction, ConsommationMp,
}                                           from './production.entity';

// ── Qualité ──────────────────────────────────────────────────────────────────
export {
  PlanControle, CritereControle,
  ControleReception, MesureControle, NonConformite,
}                                           from './qualite.entity';

// ── Expéditions ──────────────────────────────────────────────────────────────
export {
  CommandeClient, LigneCommandeClient,
  BonLivraison, LigneBl,
}                                           from './expedition.entity';

// ── Système ──────────────────────────────────────────────────────────────────
export { Utilisateur, AuditLog, Notification } from './expedition.entity';

// ── Liste complète pour TypeORM (autoLoadEntities dans app.module.ts) ────────
export const ALL_ENTITIES = [
  // Référentiels
  'Site', 'Emplacement',
  'FamilleArticle', 'Article', 'Couleur',
  'Fournisseur', 'FournisseurContact', 'CatalogueFournisseur', 'PalierPrix', 'Client',
  // Stocks
  'Lot', 'MouvementStock',
  // Achats
  'DemandeAchat', 'CommandeAchat', 'LigneCommandeAchat', 'Reception', 'LigneReception',
  // Production
  'PosteCharge', 'Gamme', 'OperationGamme', 'Nomenclature',
  'OrdreFabrication', 'DeclarationProduction', 'ConsommationMp',
  // Qualité
  'PlanControle', 'CritereControle', 'ControleReception', 'MesureControle', 'NonConformite',
  // Expéditions
  'CommandeClient', 'LigneCommandeClient', 'BonLivraison', 'LigneBl',
  // Système
  'Utilisateur', 'AuditLog', 'Notification',
  // Alignement MCD
  'Unite', 'ConversionUnite',
  'Atelier', 'TypeMachine', 'Machine', 'CalendrierPoste', 'Fermeture',
  'VersionNomenclature', 'Motif', 'OfOperation', 'ArretProduction',
  'PlanMaintenance', 'InterventionMaintenance',
  'Magasin',
  'ConnexionMachine', 'EvenementMachine',
  'ParametresSociete', 'TarifClient', 'Devis', 'LigneDevis', 'Facture', 'LigneFacture', 'Reglement',
  'NomenclatureSousProduit', 'OfComposant', 'OfSousProduit',
]; // 62 entities ✓
