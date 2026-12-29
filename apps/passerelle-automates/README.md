# Passerelle automates → ERP

Petit programme Node.js installé **dans l'usine** (PC industriel, serveur de l'atelier ou mini-PC) qui :

1. lit les automates en **OPC UA** ou **Modbus TCP** (toutes les `periodeMs`) ;
2. détecte les changements d'état (marche / arrêt / défaut), les alarmes et l'évolution des compteurs de pièces ;
3. envoie ces signaux à l'ERP : `POST /api/v1/iot/signaux` avec l'en-tête `X-Machine-Token`.

L'ERP ouvre et ferme alors automatiquement les arrêts, met à jour l'état des machines, affecte les pièces comptées à l'opération d'OF en cours et alimente le TRS.

## Installation

```bash
cd apps/passerelle-automates
npm install
copy config.exemple.json config.json      (Windows)   —   cp config.exemple.json config.json (Linux)
```

Dans l'ERP : **Production › Supervision machines › + Connecter une machine**, protocole OPC UA ou Modbus TCP.
Le jeton affiché une seule fois est à coller dans `config.json` (champ `jeton` de la machine).

```bash
npm start
```

## Tester sans automate

```bash
npm run automate-virtuel        # dans un premier terminal : automate simulé (OPC UA port 4840, Modbus port 5020)
npm start                       # dans un second terminal
```

Touches dans la fenêtre de l'automate virtuel : `a` arrêt, `d` défaut, `m` marche, `r` remise à zéro des compteurs.

## Configuration

| Champ | Rôle |
|---|---|
| `erpUrl` | URL de l'API, ex. `http://serveur-erp:3000/api/v1` |
| `periodeMs` | Cycle de lecture des automates (1000 ms conseillé) |
| `machines[].jeton` | Jeton de la machine généré par l'ERP |
| `machines[].periodeComptageMs` | Regroupement des compteurs (10 s par défaut) ; un changement d'état est toujours envoyé immédiatement |
| `machines[].etats` | Valeur de la variable d'état → `MARCHE`, `ARRET`, `DEFAUT` (défaut : 0/1/2). Un booléen est aussi accepté (vrai = marche) |
| `machines[].alarmes` | Code numérique → libellé affiché dans l'ERP |
| `source.type = "opcua"` | `endpoint`, `noeuds.etat / alarme / totalBonnes / totalRebuts`, `noeuds.autres` (valeurs libres). Optionnel : `utilisateur`, `motDePasse`, `modeSecurite` (`None`, `Sign`, `SignAndEncrypt`), `politiqueSecurite` (`None`, `Basic256Sha256`) |
| `source.type = "modbus"` | `hote`, `port`, `unitId`, `registres.<variable> = { adresse, taille: 1\|2, type: holding\|input\|coil, ordre: BE\|LE }`, `registres.autres.<nom> = { adresse, echelle }` |

Les compteurs sont lus en **valeur cumulée** (`totalBonnes`, `totalRebuts`) : l'ERP calcule l'écart entre deux lectures et gère la remise à zéro de l'automate. Aucune pièce n'est perdue si la passerelle redémarre.

## Fiabilité

- ERP injoignable : les signaux sont gardés en mémoire (jusqu'à 5 000 par machine) et renvoyés dans l'ordre au retour du réseau.
- Automate injoignable : reconnexion à chaque cycle ; l'ERP affiche la machine « hors ligne » après 60 s sans signal.
- En production, lancer la passerelle comme service Windows (NSSM) ou avec PM2 pour un redémarrage automatique.

## Côté automate (à faire avec l'automaticien du client)

Exposer, idéalement dans un bloc de données dédié à l'ERP :

| Variable | Type | Contenu |
|---|---|---|
| Etat | Int | 0 = arrêt, 1 = marche, 2 = défaut (ou la codification existante, déclarée dans `etats`) |
| Alarme | Int | 0 = aucune, sinon code du défaut actif |
| CompteurBonnes | UDInt | Pièces bonnes cumulées |
| CompteurRebuts | UDInt | Rebuts cumulés |

Sur Siemens S7-1200 / S7-1500 : activer le serveur OPC UA de la CPU et rendre le bloc accessible ; les nœuds ressemblent à `ns=3;s="DB_ERP"."Etat"`.
