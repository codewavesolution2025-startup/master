# Cellule robotisée virtuelle

La page Production → Cellule robotisée propose des cycles virtuels sur les machines connectées au protocole SIMULATEUR. Une opération d’OF du même site et du même poste peut être associée au cycle. En l’absence d’opération, le mode autonome sert à la démonstration.

Le brouillon est validé par un utilisateur habilité, puis démarré lorsque la cellule est en marche et communique récemment. Un seul cycle virtuel peut être en cours par cellule. Les étapes prise, transfert, dépose et retour sont répétées pour chaque pièce virtuelle. Les actions sont enregistrées avec leur auteur et leur date.

Le conseil de lot utilise la priorité de maintenance. Il propose 20 pièces en suivi normal et 5 pièces lorsque les données sont insuffisantes ou qu’un contrôle est recommandé. La durée estimée utilise la cadence nominale. Ces règles restent à valider avec les opérateurs.

La lecture accélérée fait avancer les étapes virtuelles à intervalles courts. Les cycles n’envoient aucune commande à un automate et ne modifient ni les quantités d’OF ni les stocks. Le schéma du bras est illustratif et ne représente pas une trajectoire validée.

Pour une cellule physique, un projet d’intégration distinct devra être validé par les responsables de sécurité et les automaticiens du site, avec les protections matérielles et procédures applicables.

La migration TypeORM `1790850000000-CyclesRobotVirtuels` crée le stockage. Le script `apps/backend/scripts/apply-cycles-robot-local.cjs` applique uniquement cette migration à une base locale.
