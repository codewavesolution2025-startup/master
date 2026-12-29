# Connexion des machines / automates

## Architecture

```
 Automates (Siemens, Schneider, Omron…)
   │  OPC UA / Modbus TCP          (réseau atelier)
   ▼
 Passerelle  apps/passerelle-automates   (PC de l'usine)
   │  HTTPS  POST /api/v1/iot/signaux  + X-Machine-Token
   ▼
 ERP (NestJS)  ──►  arrets_production · machines.etat · of_operations.qte_* · evenements_machine
   ▼
 Écrans : Supervision machines · Arrêts machine · OF (onglet Opérations) · Reporting TRS
```

L'ERP n'accède jamais directement aux automates : seule la passerelle, placée dans le réseau de l'atelier, les lit.
Le réseau industriel reste isolé ; seul un flux sortant HTTPS vers l'ERP est nécessaire.

## Base de données (migration 1790600000000-ConnexionMachines)

| Élément | Rôle |
|---|---|
| `connexions_machine` | Une connexion par machine : protocole, adresse, jeton (haché SHA-256), cadence nominale, état courant, alarme, compteurs cumulés, dernier signal |
| `evenements_machine` | Journal brut des signaux (purgé après `IOT_RETENTION_JOURS`, 30 par défaut) |
| `arrets_production.source` | `MANUEL` ou `AUTOMATE` ; `code_alarme` |
| Motif `AUTO_NQ` | « Arrêt automate non qualifié », à requalifier par l'opérateur |

## Règles de gestion

- **DEFAUT** → ouverture d'un arrêt « Panne machine » avec le code alarme ; la machine passe `EN_PANNE`.
- **ARRET** → ouverture d'un arrêt « non qualifié » ; l'opérateur le qualifie dans *Arrêts machine* (bouton Qualifier).
- **ARRET puis DEFAUT** → l'arrêt non qualifié devient une panne.
- **MARCHE** → fermeture de l'arrêt automate en cours ; la machine redevient `DISPONIBLE`.
- **Micro-arrêt** : un arrêt non qualifié plus court que `seuilMicroArretSec` (60 s par défaut, réglable par machine) n'est pas enregistré ; la perte reste visible dans la performance.
- **Comptage** : les pièces sont ajoutées à l'opération d'OF `EN_COURS` sur la machine (à défaut sur son poste) ; à la fin de l'opération, la quantité comptée est proposée.
- **Hors ligne** : aucun signal depuis 60 s.

## API

| Méthode | Route | Accès |
|---|---|---|
| POST | `/iot/signaux` | jeton machine (`X-Machine-Token`) |
| GET | `/iot/supervision` | connecté |
| POST | `/iot/connexions` | ADMIN, RESP_PROD — renvoie le jeton une seule fois |
| PUT | `/iot/connexions/:id` | ADMIN, RESP_PROD |
| POST | `/iot/connexions/:id/jeton` | ADMIN, RESP_PROD — nouveau jeton |
| GET | `/iot/machines/:machineId/evenements` | connecté |
| GET / PUT | `/iot/simulateur` | PUT : ADMIN, RESP_PROD |
| PUT | `/arrets/:id/motif` | requalification d'un arrêt |

Format d'un envoi :

```json
{ "signaux": [
  { "horodatage": "2026-10-01T08:15:02Z", "etat": "DEFAUT", "alarme": "E205 Bourrage" },
  { "horodatage": "2026-10-01T08:15:00Z", "totalBonnes": 15230, "totalRebuts": 41 }
] }
```

Champs possibles : `etat` (MARCHE, ARRET, DEFAUT), `alarme` (chaîne vide = acquittée), `bonnes` / `rebuts` (incréments)
ou `totalBonnes` / `totalRebuts` (compteurs cumulés), `donnees` (valeurs libres). Liste vide = signe de vie.

## Simulateur intégré

Pour les démonstrations : connecter une machine avec le protocole « Simulateur », puis *Démarrer le simulateur*
dans l'écran Supervision (ou `IOT_SIMULATEUR=true` dans `.env` pour le lancer au démarrage).
Variables : `IOT_SIMULATEUR_PERIODE_MS` (5000), `IOT_RETENTION_JOURS` (30).
Les arrêts et comptages produits par le simulateur sont réels dans la base : à utiliser sur une base de démonstration.

## Étapes du pilote chez le client

1. Réponses au questionnaire (parc machines, marques, protocoles, réseau).
2. Choisir 1 ou 2 machines pilotes ; l'automaticien expose les 4 variables (état, alarme, compteurs).
3. Installer la passerelle sur un PC de l'atelier, la tester avec l'automate virtuel, puis sur la vraie machine.
4. Valider pendant 2 semaines : arrêts détectés vs réels, comptage vs déclarations, TRS.
5. Étendre au reste du parc.

MQTT (capteurs IoT, box industrielles) : prévu en extension de la passerelle si le questionnaire le révèle.
