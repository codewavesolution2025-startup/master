# Alignement du schéma sur le MCD

Migration `1790450000000-AlignementMcd` : **additive**. Aucune table ni colonne existante n'est supprimée ou renommée. Toutes les nouvelles colonnes sont facultatives ou ont une valeur par défaut, donc les modules NestJS et les écrans React existants fonctionnent sans modification.

## Ce qui est ajouté

| Domaine | Tables créées | Colonnes ajoutées aux tables existantes |
|---|---|---|
| Référentiels | `unites`, `conversions_unite` | `articles` : `unite_id`, `taux_tva`, `cump`, `code_barre`, `photo_url` · `familles_articles` : `parent_id` |
| Ressources | `ateliers`, `types_machine`, `machines`, `calendriers_poste`, `fermetures` | `postes_charge` : `atelier_id`, `etat` · `operations_gamme` : `machine_id`, `sous_traitee`, `fournisseur_id` |
| Données techniques | `versions_nomenclature` | `nomenclatures` : `version_id` |
| Production | `of_operations`, `motifs`, `arrets_production` | `ordres_fabrication` : `nomenclature_version_id`, `ligne_commande_client_id`, `priorite` · `declarations_production` : `of_operation_id`, `motif_rebut_id`, `lot_produit_id` |
| Qualité | — | `plans_controle` : `type_controle`, `operation_gamme_id` · `controles_reception` : `type_controle`, `of_id`, `of_operation_id` (`reception_id` et `lot_id` deviennent facultatifs) |
| Maintenance | `plans_maintenance`, `interventions_maintenance` | — |

## Reprise des données existantes

- Les unités saisies en texte (`pce`, `kg`, `L`, `N.m`…) alimentent `unites`, et `articles.unite_id` est renseigné.
- Un atelier principal est créé par site, et les postes de charge y sont rattachés.
- Pour chaque article qui a une nomenclature, une version 1 `VALIDEE` est créée. Les lignes et les OF existants y sont rattachés.
- Les codes de `declarations_production.code_motif_rebut` alimentent `motifs`.

## fn_lancer_of

La fonction garde son comportement (contrôle du stock, réservations FIFO) et ajoute :

1. un contrôle « OF introuvable ». Avant, un identifiant inexistant renvoyait `succes: true` ;
2. le choix de la version de nomenclature `VALIDEE`, figée sur l'OF ;
3. la prise en compte de `quantite_base` (1 par défaut, donc les calculs restent identiques) ;
4. la copie des opérations de la gamme dans `of_operations`, avec le temps prévu (préparation + unitaire × quantité + nettoyage).

## Exécution

```bash
cd apps/backend
npm run typeorm -- migration:run    -d src/database/data-source.ts
npm run typeorm -- migration:revert -d src/database/data-source.ts   # retour arrière
```

Sans le CLI TypeORM (Render, psql) : exécuter `infra/postgres/migrations/alignement_mcd_up.sql` dans une transaction. Le retour arrière se fait avec `alignement_mcd_down.sql`.

## Tests effectués

Sur une copie de `backup.dump` (46 tables, données réelles) :

- migration, retour arrière puis nouvelle migration : OK ;
- lancement d'un OF : 5 opérations créées, 4 réservations, version figée ;
- `tsc --noEmit` sur tout le backend (TypeScript 5.4, mode strict) : 0 erreur ;
- CLI du projet (`typeorm-ts-node-commonjs`) : migration détectée et exécutée.

## Point d'attention sur les migrations

Les entités TypeORM ne décrivent pas exactement le schéma réel : noms de contraintes, colonnes `uuid` typées `varchar`, types ENUM, colonnes générées. Sur la base actuelle, `migration:generate` produit environ 460 fausses différences. Il faut donc **écrire les migrations à la main**, comme celle-ci, et ne jamais activer `synchronize`.

## Hors périmètre (volontairement)

- **Magasin** : le couple `sites` + `emplacements.zone` remplit déjà ce rôle.
- **Stock** : la vue matérialisée `mv_stock_actuel` remplace la table `STOCK` du MCD.
- **Rôles et permissions en table** : le RBAC par énumération (`RolesGuard`) est conservé.
- **Compteurs** : la génération des références existe déjà dans les services.
