# Fabrication (nomenclatures, gammes, OF) — inspirée d'Odoo

## Nomenclatures (Production › Nomenclatures)

- Un article peut avoir **plusieurs nomenclatures** (variantes de fabrication, matière de substitution, sous-traitance…).
- **Séquence** : la nomenclature active de plus petite séquence est proposée par défaut sur les OF ; les autres restent choisissables.
- **Type** : *Fabrication* (OF), *Kit* (jamais fabriqué : remplacé par ses composants dans les nomenclatures et OF qui l'utilisent), *Sous-traitance*.
- **Statuts** : Brouillon → Active → Archivée (réactivable). Dupliquer crée une nouvelle version brouillon.
- **Composants** : quantité pour la quantité produite de la nomenclature, perte %, opération de consommation.
- **Sous-produits** : quantité et part du coût de fabrication qui leur est affectée.
- **Consommation** : *flexible* (écarts acceptés), *avertissement* (écart à confirmer à la production), *stricte* (aucun écart).
- **Structure & coûts** : arbre multi-niveaux (sous-ensembles fabriqués selon leur nomenclature par défaut), stock, délai, coût des composants (CUMP sinon prix d'achat) et des opérations (temps × coût horaire du poste).
- **Cas d'emploi** : nomenclatures dans lesquelles un article est composant.
- Anti-cycle vérifié sur toute la profondeur.

## Gammes (Production › Gammes)

- Opérations : poste, machine, temps de préparation / unitaire / nettoyage, instructions, point de contrôle.
- Durée **calculée** possible : moyenne du temps unitaire réel des N derniers OF.
- Une gamme peut servir à plusieurs nomenclatures ; la gamme d'un OF est celle de sa nomenclature.

## Ordres de fabrication (Production › Ordres de fabrication)

Brouillon → **Confirmé** → En cours → À clôturer → **Fait** (+ Bloqué, Annulé)

| Action | Effet |
|---|---|
| Confirmer | Composants de l'OF (kits éclatés), sous-produits et ordres de travail générés depuis la nomenclature choisie |
| Vérifier la disponibilité | Réserve les quantités disponibles sur le site (hors réservations des autres OF) |
| Modifier la quantité | Composants, sous-produits et temps recalculés au prorata |
| Composants | Ajout / modification / suppression possibles jusqu'à la fin |
| Produire / Marquer comme fait | Consommations (lots : DLUO puis ancienneté), entrée du lot produit au coût réel (CUMP mis à jour), sous-produits, clôture ; **reliquat** optionnel (nouvel OF confirmé pour la quantité restante) |
| Rebut | Sortie de stock d'un composant ou du produit |
| Coûts & traçabilité | Prévu / réel (matières, main-d'œuvre), lots consommés → lot produit |

Le calcul des besoins (Achats › MRP) utilise désormais les composants restant à consommer des OF confirmés, et la nomenclature choisie pour les OF brouillons.

Migration : `1790700000000-FabricationOdoo`.
