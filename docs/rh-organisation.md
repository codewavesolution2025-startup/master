# RH — Qui fait quoi, où, sur quelle machine

Menu **RH**, nouveaux onglets :

| Onglet | Rôle |
|---|---|
| 🏭 **Qui fait quoi** | Plan d'une journée : ateliers → postes → machines, et magasins, avec les personnes affectées (rôle, équipe, présent / absent / repos, niveau d'habilitation) et les opérations d'OF **en cours** avec leur opérateur. Points d'attention : personne non habilitée, habilitation expirée ou qui expire, personne affectée mais en congé, machine sans personne habilitée, pas de remplaçant. Liste des personnes sans affectation. |
| 🎖️ **Habilitations** | Matrice personnes × postes / machines / magasins. Niveaux : Apprenti, Autonome, Expert, Formateur ; date d'obtention, d'expiration, validée par. Ligne « personnes habilitées » = couverture (0 = personne, 1 = pas de remplaçant). |
| 📌 **Affectations** | Qui est affecté où (poste, machine, magasin ou atelier), avec quel rôle (opérateur, régleur, chef d'équipe, contrôleur, magasinier, cariste, maintenance, responsable), sur quelle période, quelle équipe. « Terminer » garde l'historique. |
| 🕒 **Équipes** | Horaires (matin, après-midi, nuit, journée…), jours travaillés, rattachement des employés. |
| 🧾 **Activité** | Ce qui a réellement été fait : opérations d'OF (opérateur, quantités, temps), mouvements de stock et arrêts saisis, filtrable par personne, machine, poste ou magasin. Synthèse par personne. |

**Fiche employé** (clic sur un nom) : où il travaille aujourd'hui, équipe, atelier, compte de connexion lié, habilitations, affectations et historique, activité des 7 derniers jours.

## Règles

- Une habilitation sur un **poste** vaut pour toutes ses machines ; une habilitation **machine** suffit pour une opération du poste.
- Affecter une personne non habilitée, habilitation expirée ou en congé : demande de confirmation. Deux affectations de la même personne sur la même ressource et la même période : refusé.
- **Démarrer une opération d'OF** : on choisit l'opérateur (les personnes habilitées sont proposées ; par défaut, la fiche liée au compte connecté). Non habilité ou absent : confirmation. L'opérateur peut être changé tant que l'opération n'est pas terminée.
- Les mouvements de stock, déclarations et arrêts sont attribués à une personne via le **compte de connexion lié** à sa fiche (fiche employé → « Compte de connexion »). Les comptes ayant la même adresse e-mail qu'un employé sont liés automatiquement par la migration.
- Écriture réservée à Administrateur, Directeur et Responsable production.

## Installation

```
cd apps/backend
npm run typeorm -- migration:run -d src/database/data-source.ts
```
Migration : `1790750000000-RhOrganisation` (tables `equipes`, `habilitations`, `affectations` ; colonnes `employes.utilisateur_id / equipe_id / atelier_id`, `of_operations.operateur_id`).

Données d'exemple (facultatif) : `infra/postgres/demo/demo_rh.sql` ; suppression : `demo_rh_nettoyage.sql`.
