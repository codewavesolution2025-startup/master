# Positionnement IA — dossier Startup Act Tunisie

## Synthèse

**Supply Chain Industrielle** est un ERP pour les opérations de PME industrielles. Son assistant permet de formuler une demande en langage naturel, de préparer des actions métier et de les présenter à l’utilisateur avant confirmation. Le cas de démonstration le plus abouti dans le projet est la préparation d’un ordre de fabrication (OF) à partir des articles, nomenclatures, gammes et stocks de l’ERP.

La candidature doit présenter l’IA comme une interface conversationnelle reliée à des processus industriels structurés, avec validation humaine et contrôle des règles ERP. Elle ne doit pas présenter le prototype actuel comme un moteur autonome d’optimisation de production.

## Ce que le prototype montre actuellement

- L’interface de l’assistant est intégrée à l’ERP.
- L’utilisateur peut demander la préparation d’un OF en indiquant un article, une quantité et un site.
- L’application vérifie l’existence de l’article, d’une nomenclature active et d’un site autorisé.
- Une proposition d’OF est présentée avec un aperçu avant confirmation.
- L’ERP prépare ensuite le détail de l’OF à partir des données métier, notamment les composants et les opérations.
- Le serveur expose aussi des consultations de rapports prédéfinis et la génération de rapports téléchargeables.
- Le projet peut être configuré avec Ollama et un modèle local ; le mode local réduit la dépendance à un fournisseur d’IA distant.

### Formulation technique à garder exacte

Dans la configuration locale actuelle, la reconnaissance de la demande de création d’OF utilise une extraction déterministe de la référence, de la quantité et du site. Les règles ERP résolvent l’article et la nomenclature, puis construisent la proposition. Le modèle local sert aux autres échanges compatibles avec l’API utilisée par l’application, mais il ne faut pas attribuer à Qwen la sélection de nomenclature ou le calcul MRP de l’OF dans ce parcours.

Formulation recommandée : **« assistant industriel connecté à l’ERP, qui transforme une demande en proposition d’action contrôlée par les règles métier »**.

À éviter tant que cela n’a pas été développé et mesuré : **« l’IA optimise automatiquement la production », « prédit les ruptures », « comprend toute demande sans contrainte »** ou « planifie seule les ateliers ».

## Proposition de valeur à tester auprès des entreprises

Les PME industrielles jonglent avec des données dispersées entre stocks, nomenclatures et production. Supply Chain Industrielle vise à réduire le délai entre une demande opérationnelle et une action ERP exploitable, tout en aidant l’utilisateur à vérifier les conséquences avant de confirmer.

Hypothèses à valider avec des entreprises tunisiennes :

1. La préparation manuelle des OF prend du temps et entraîne des oublis de composants ou d’opérations.
2. Les équipes veulent saisir leurs besoins en langage naturel, mais gardent le contrôle sur les actions enregistrées.
3. Les PME préfèrent une solution modulaire et déployable à coût accessible à un ERP lourd et long à paramétrer.

Ces points sont des hypothèses produit, pas des résultats clients établis à ce jour.

## Démonstration conseillée — environ 3 minutes

1. Présenter un article actif et sa nomenclature dans l’ERP.
2. Demander à l’assistant de préparer un OF pour une quantité donnée sur un site.
3. Montrer les vérifications faites par l’ERP et l’aperçu du produit, de la gamme et des composants requis.
4. Montrer le cas où un composant est indisponible et expliquer la décision proposée à l’utilisateur.
5. Faire confirmer le brouillon uniquement après lecture de l’aperçu, puis ouvrir l’OF préparé.
6. Terminer en montrant que l’action est rattachée aux données ERP et reste soumise aux droits de l’utilisateur.

Pour la démonstration, utiliser un jeu de données de test réinitialisable et l’annoncer comme tel. Ne pas présenter les stocks fictifs de démonstration comme des stocks réels ni les résultats du jeu de données comme des résultats obtenus chez un client.

## Mesures à produire avant la candidature

Définir un protocole avant le test, puis mesurer sur des demandes représentatives :

| Mesure | Comparaison à documenter |
|---|---|
| Temps de préparation d’un OF | Saisie manuelle contre préparation avec l’assistant |
| Exactitude des champs | Article, quantité, site, nomenclature et date lorsqu’elle est demandée |
| Taux de propositions utilisables | Acceptées sans correction / toutes les propositions |
| Corrections humaines | Nombre et nature des corrections avant confirmation |
| Erreurs bloquées | Article inactif, nomenclature absente, site non autorisé, stock insuffisant |
| Performance locale | Latence et ressources utilisées sur le matériel cible |

Garder les demandes de test, les versions du logiciel et du modèle, les résultats bruts et les corrections. Séparer les performances du parseur déterministe de celles des réponses générées par le modèle.

## Renforcement produit recommandé

Le principal risque de perception est que le comité voie un ERP classique auquel on a ajouté un chat. Pour établir une innovation défendable :

- valider le problème et le parcours avec des responsables de production, approvisionneurs et dirigeants de PME ;
- faire interpréter la demande par le modèle local avec une sortie structurée, puis valider chaque champ côté serveur ;
- conserver les règles déterministes pour les contrôles critiques et afficher les sources ERP utilisées ;
- enregistrer les propositions, confirmations, refus et corrections pour pouvoir mesurer le taux de réussite ;
- élargir ensuite à un cas métier adjacent, par exemple la proposition d’une demande d’achat liée à un besoin MRP, sans laisser l’IA exécuter seule l’action.

Le passage du parseur à une extraction structurée par modèle doit être testé avant d’être revendiqué comme capacité du produit.

## Argument de scalabilité

Le produit peut viser un segment homogène de PME industrielles ayant des besoins communs en stocks, achats et production. Le dossier devra montrer comment le déploiement se répète : configuration des articles et nomenclatures, rôles par site, import des données, formation, hébergement et support. Le caractère scalable doit être étayé par un modèle de revenus et des signes de demande, pas seulement par la possibilité technique d’ajouter des serveurs.

Éléments à recueillir :

- segment initial choisi et taille documentée du marché accessible ;
- entretiens clients et problèmes récurrents observés ;
- pilotes, lettres d’intérêt ou utilisateurs actifs ;
- coût et durée de déploiement par entreprise ;
- tarification prévue et part récurrente des revenus ;
- plan d’acquisition et capacité de l’équipe à livrer plusieurs déploiements.

## Informations manquantes pour constituer le dossier

- statut de constitution de la société, date et forme juridique ;
- répartition du capital et effectif ;
- secteur et profil des premiers clients visés ;
- entretiens, pilotes, lettres d’intérêt, utilisateurs et indicateurs disponibles ;
- compétences des fondateurs et rôles de l’équipe ;
- modèle de déploiement, tarification et prévision commerciale ;
- mesures obtenues sur le POC selon le protocole ci-dessus.

## Référence au processus officiel

Startup Tunisia indique que l’évaluation examine le concept, le modèle économique, le pitch et la démonstration ; le POC constitue une exigence minimale. Les critères incluent notamment l’innovation et la scalabilité, en plus de l’âge, de la taille et de l’indépendance du capital de la société.

- [Critères et étapes du label — Startup Tunisia](https://startup.gov.tn/index.php/fr/startup_act/how_to_obtain_the_label)
- [FAQ officielle sur les critères du label](https://support.startup.gov.tn/support/solutions/articles/73000565084-quels-sont-les-crit%C3%A8res-pour-obtenir-le-label-startup-)
