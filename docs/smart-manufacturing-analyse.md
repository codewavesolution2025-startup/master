# Analyse de production

Dans Production → Supervision machines, le panneau Intelligence de production compare les comptages des 60 minutes de référence aux 15 dernières minutes complètes. Les intervalles de cinq minutes sans comptage sont inconnus et exclus. La comparaison exige neuf intervalles de référence, trois récents et au moins 20 et 5 pièces respectivement.

Une baisse de cadence de 20 % déclenche une recommandation de vérification. La hausse des rebuts exige au moins 20 pièces récentes, trois points de pourcentage d’écart et un test de proportions au seuil de 1,96. Ces seuils sont des heuristiques initiales à valider sur le terrain. L’estimation de fin utilise les bonnes pièces des trois derniers intervalles et suppose une cadence constante. Elle requiert une opération en cours et une machine en marche.

Le protocole source est enregistré avec chaque nouveau signal. Les anciens signaux sans source sont exclus des analyses afin de séparer simulation et automate. Le menu de scénarios utilise des données fictives en mémoire et ne modifie aucun OF. L’assistant de production peut également demander « Analyse les tendances de production » et obtenir une réponse chiffrée locale.

Les analyses fonctionnent sans abonnement à un modèle de langage. Le chat général conserve la configuration de son fournisseur. Aucune commande robot n’est envoyée par ces analyses. Une prédiction de panne validée nécessite un historique de pannes étiquetées et une évaluation des fausses alertes.
