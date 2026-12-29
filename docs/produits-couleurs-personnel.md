# Produits finis / semi-finis, personnel des OF, plasturgie (couleurs)

Migration : `1790800000000-ProduitsCouleursPersonnelOf`. Démo : `infra/postgres/demo/demo_plasturgie.sql` (suppression : `demo_plasturgie_nettoyage.sql`).

## 1. Produit fini (PF) et semi-fini (SF)

| | Produit fini | Semi-fini |
|---|---|---|
| Fabriqué par OF | oui | oui |
| Vendu (devis, commandes, factures) | oui | **non** (refusé) sauf si « Vendable » coché |
| Consommé dans une autre nomenclature | rarement | oui |
| Entrée en stock à la production | magasin **PF** du site | magasin **en-cours / bord de ligne** |

- Fiche article : **type** (Produit fini, Semi-fini, Matière première, Emballage, Consommable) et **rôle** (Vendable, Fabriqué, Achetable), proposé selon le type et modifiable.
- Les listes de choix suivent le rôle : ventes → articles vendables ; achats → articles achetables ; OF et nomenclatures → articles fabriqués.
- Articles : filtres par type (compteurs), par rôle, par couleur.
- OF : badge PF / SF, filtre « Produits finis / Semi-finis ».
- **OF des semi-finis** : dans l'OF d'un produit fini, onglet Composants → « Créer les OF des semi-finis ». Pour chaque semi-fini manquant (besoin − stock − OF déjà lancés), un OF enfant est créé et lié ; il se termine avant le début de l'OF parent.

## 2. Personnel d'un ordre de fabrication

OF → onglet **Personnel** :
- **Responsable** de l'OF (les chefs d'équipe et responsables affectés ce jour-là sont proposés en premier) ;
- **opérateur de chaque ordre de travail**, choisi parmi les personnes habilitées sur la machine ou le poste, avec leur niveau, leur absence éventuelle et leur affectation ;
- **Proposer** : prend la personne affectée à cette machine ce jour-là (RH › Qui fait quoi), habilitée, présente et non apprentie ;
- une personne non habilitée ou absente demande une confirmation.

On retrouve ces informations dans la liste des OF (colonne Personnel), dans la fiche employé (**Travail confié**) et au démarrage de l'opération.

## 3. Plasturgie : produits de plusieurs couleurs

- **Couleurs** (Référentiels › Articles › 🎨 Couleurs) : code, RAL, teinte, **clarté** (1 = naturel … 9 = noir), **mélange-maître** (colorant) et **dosage %**.
- **Variantes** : sur un produit (le modèle, ex. « Seau 10 L »), bouton « 🎨 Couleurs » → une variante par couleur (PF-SEAU-10L-ROUGE…). On vend et on fabrique la variante ; le modèle ne peut être ni vendu ni fabriqué directement.
- **Une seule nomenclature et une seule gamme** pour toutes les couleurs : celles du modèle. La ligne de matière (granulés) est cochée « 🎨 à colorer ».
- À la confirmation de l'OF d'une variante, le **colorant de sa couleur** est ajouté aux composants : quantité = matière à colorer × dosage.
- Les carottes et rebuts rebroyés peuvent être déclarés en **sous-produit** de la nomenclature.
- **Ordre des couleurs** (Ordres de fabrication › 🎨 Ordre des couleurs) : pour chaque presse, l'ordre prévu est comparé à l'ordre proposé, du clair au foncé, avec :
  - le temps de changement de couleur et la matière purgée ;
  - « Appliquer » recalcule les dates prévues et l'ordre de passage.
- Le temps de changement et la purge se règlent sur chaque presse (Référentiels › Postes de charge). Vers une teinte plus claire, ils sont majorés : ×(1 + écart de clarté ÷ 2).
