import { Module } from '@nestjs/common';
import { CycleRobotVirtuel } from './entities/cycle-robot-virtuel.entity';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  // Référentiels
  Site, Emplacement, FamilleArticle, Article, Couleur,
  Fournisseur, FournisseurContact, CatalogueFournisseur, PalierPrix, Client,
  // Stocks
  Lot, MouvementStock,
  // Achats
  DemandeAchat, CommandeAchat, LigneCommandeAchat, Reception, LigneReception,
  // Production
  PosteCharge, Gamme, OperationGamme, Nomenclature,
  OrdreFabrication, DeclarationProduction, ConsommationMp,
  // Qualité
  PlanControle, CritereControle, ControleReception, MesureControle, NonConformite,
  // Expéditions
  CommandeClient, LigneCommandeClient, BonLivraison, LigneBl,
  // Système
  Utilisateur, AuditLog, Notification,
  // Alignement MCD
  Unite, ConversionUnite,
  Atelier, TypeMachine, Machine, CalendrierPoste, Fermeture,
  VersionNomenclature, Motif, OfOperation, ArretProduction,
  PlanMaintenance, InterventionMaintenance,
  Magasin,
  ConnexionMachine, EvenementMachine,
  ParametresSociete, TarifClient, Devis, LigneDevis, Facture, LigneFacture, Reglement,
  NomenclatureSousProduit, OfComposant, OfSousProduit,
} from './entities';

/**
 * Enregistre toutes les entités auprès de TypeORM.
 *
 * Avec `autoLoadEntities: true`, TypeORM ne connaît que les entités déclarées
 * dans un `TypeOrmModule.forFeature()`. Une relation vers une entité qui n'est
 * déclarée nulle part provoque l'erreur « Entity metadata for X#y was not found ».
 * Ce module garantit que tout le schéma est chargé, quels que soient les modules métier.
 */
export const ALL_ENTITY_CLASSES = [
  CycleRobotVirtuel,
  Site, Emplacement, FamilleArticle, Article, Couleur,
  Fournisseur, FournisseurContact, CatalogueFournisseur, PalierPrix, Client,
  Lot, MouvementStock,
  DemandeAchat, CommandeAchat, LigneCommandeAchat, Reception, LigneReception,
  PosteCharge, Gamme, OperationGamme, Nomenclature,
  OrdreFabrication, DeclarationProduction, ConsommationMp,
  PlanControle, CritereControle, ControleReception, MesureControle, NonConformite,
  CommandeClient, LigneCommandeClient, BonLivraison, LigneBl,
  Utilisateur, AuditLog, Notification,
  Unite, ConversionUnite,
  Atelier, TypeMachine, Machine, CalendrierPoste, Fermeture,
  VersionNomenclature, Motif, OfOperation, ArretProduction,
  PlanMaintenance, InterventionMaintenance,
  Magasin,
  ConnexionMachine, EvenementMachine,
  ParametresSociete, TarifClient, Devis, LigneDevis, Facture, LigneFacture, Reglement,
  NomenclatureSousProduit, OfComposant, OfSousProduit,
];

@Module({
  imports: [TypeOrmModule.forFeature(ALL_ENTITY_CLASSES)],
  exports: [TypeOrmModule],
})
export class EntitiesModule {}
