#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// Passerelle automates → ERP Supply Chain
//
// Lit périodiquement les automates (OPC UA, Modbus TCP, ou simulation) et envoie
// à l'ERP les changements d'état, les alarmes et les compteurs de pièces :
//     POST {erpUrl}/iot/signaux   (en-tête X-Machine-Token = jeton de la machine)
//
// Utilisation :  node passerelle.js config.json
//
// - Un signe de vie est envoyé à chaque cycle : l'ERP affiche « hors ligne » après 60 s sans signal.
// - En cas de coupure réseau, les signaux sont gardés en mémoire et renvoyés dans l'ordre.
// - Si l'automate ne répond pas, rien n'est envoyé (la machine passe « hors ligne » côté ERP).
// ═══════════════════════════════════════════════════════════════════════════

const fs = require('fs');
const path = require('path');

const ETATS_VALIDES = ['MARCHE', 'ARRET', 'DEFAUT'];
const ETATS_PAR_DEFAUT = { 0: 'ARRET', 1: 'MARCHE', 2: 'DEFAUT' };
const TAILLE_MAX_FILE = 5000;
const TAILLE_LOT = 500;

const log = (niveau, ...args) => console.log(new Date().toISOString(), niveau.padEnd(5), ...args);

// ── Lecteurs par protocole ──────────────────────────────────────────────────

/** OPC UA (Siemens S7-1500, Beckhoff, Schneider M580, B&R, Omron NX…) */
class LecteurOpcUa {
  constructor(source) {
    this.source = source;
    this.client = null;
    this.session = null;
    this.cles = Object.entries(source.noeuds || {}).filter(([, v]) => typeof v === 'string');
    this.autres = Object.entries(source.noeuds?.autres || {});
  }

  async connecter() {
    const { OPCUAClient, MessageSecurityMode, SecurityPolicy } = require('node-opcua-client');
    this.client = OPCUAClient.create({
      applicationName: 'Passerelle ERP Supply Chain',
      endpointMustExist: false,
      securityMode: MessageSecurityMode[this.source.modeSecurite || 'None'],
      securityPolicy: SecurityPolicy[this.source.politiqueSecurite || 'None'],
      connectionStrategy: { maxRetry: 0, initialDelay: 1000, maxDelay: 5000 },
    });
    await this.client.connect(this.source.endpoint);
    const identite = this.source.utilisateur
      ? { type: 1, userName: this.source.utilisateur, password: this.source.motDePasse }
      : undefined;
    this.session = await this.client.createSession(identite);
  }

  async lire() {
    const toutes = [...this.cles, ...this.autres];
    const valeurs = await this.session.read(toutes.map(([, nodeId]) => ({ nodeId, attributeId: 13 })));
    const r = { donnees: {} };
    toutes.forEach(([cle], i) => {
      const dv = valeurs[i];
      if (dv.statusCode.value !== 0) throw new Error(`Lecture ${cle} : ${dv.statusCode.name}`);
      const v = dv.value.value;
      if (i < this.cles.length) r[cle] = typeof v === 'bigint' ? Number(v) : v;
      else r.donnees[cle] = typeof v === 'bigint' ? Number(v) : v;
    });
    return r;
  }

  async fermer() {
    try { await this.session?.close(); } catch { /* ignoré */ }
    try { await this.client?.disconnect(); } catch { /* ignoré */ }
    this.session = null; this.client = null;
  }
}

/** Modbus TCP (automates d'entrée de gamme, variateurs, compteurs, passerelles série) */
class LecteurModbus {
  constructor(source) {
    this.source = source;
    this.client = null;
  }

  async connecter() {
    const ModbusRTU = require('modbus-serial');
    this.client = new ModbusRTU();
    await this.client.connectTCP(this.source.hote, { port: this.source.port || 502 });
    this.client.setID(this.source.unitId ?? 1);
    this.client.setTimeout(this.source.timeoutMs || 2000);
  }

  /** Registre : { adresse, taille: 1|2 (mots), type: 'holding'|'input'|'coil', ordre: 'BE'|'LE' } */
  async lireRegistre(def) {
    const taille = def.taille || 1;
    if (def.type === 'coil') return (await this.client.readCoils(def.adresse, 1)).data[0];
    const lecture = def.type === 'input'
      ? await this.client.readInputRegisters(def.adresse, taille)
      : await this.client.readHoldingRegisters(def.adresse, taille);
    const mots = lecture.data;
    if (taille === 1) return mots[0];
    const [fort, faible] = def.ordre === 'LE' ? [mots[1], mots[0]] : [mots[0], mots[1]];
    return fort * 65536 + faible;
  }

  async lire() {
    const r = { donnees: {} };
    for (const [cle, def] of Object.entries(this.source.registres || {})) {
      if (cle === 'autres') continue;
      r[cle] = await this.lireRegistre(def);
    }
    for (const [cle, def] of Object.entries(this.source.registres?.autres || {})) {
      const v = await this.lireRegistre(def);
      r.donnees[cle] = def.echelle ? v * def.echelle : v;
    }
    return r;
  }

  async fermer() {
    await new Promise((ok) => (this.client?.isOpen ? this.client.close(ok) : ok()));
    this.client = null;
  }
}

/** Simulation : pour tester la chaîne passerelle → ERP sans automate */
class LecteurSimulation {
  constructor(source) {
    this.cadence = source.cadence || 600; // pièces/heure
    this.etat = 1; this.bonnes = 0; this.rebuts = 0; this.alarme = 0; this.reste = 0; this.dernier = Date.now();
  }
  async connecter() {}
  async lire() {
    const dt = (Date.now() - this.dernier) / 1000; this.dernier = Date.now();
    if (this.etat === 1) {
      const n = Math.round((this.cadence / 3600) * dt * (0.8 + Math.random() * 0.2));
      for (let i = 0; i < n; i++) (Math.random() < 0.03 ? this.rebuts++ : this.bonnes++);
      const t = Math.random();
      if (t < 0.005) { this.etat = 2; this.alarme = 205; this.reste = 30; }
      else if (t < 0.02) { this.etat = 0; this.reste = 10; }
    } else if (--this.reste <= 0) { this.etat = 1; this.alarme = 0; }
    return { etat: this.etat, alarme: this.alarme, totalBonnes: this.bonnes, totalRebuts: this.rebuts, donnees: { temperature: 40 + Math.random() * 5 } };
  }
  async fermer() {}
}

const LECTEURS = { opcua: LecteurOpcUa, modbus: LecteurModbus, simulation: LecteurSimulation };

// ── Machine : lecture, détection des changements, file d'envoi ─────────────

class MachineConnectee {
  constructor(conf, erpUrl) {
    if (!conf.jeton) throw new Error(`Machine ${conf.nom} : jeton manquant`);
    const Lecteur = LECTEURS[conf.source?.type];
    if (!Lecteur) throw new Error(`Machine ${conf.nom} : type de source inconnu « ${conf.source?.type} »`);
    this.nom = conf.nom;
    this.jeton = conf.jeton;
    this.erpUrl = erpUrl.replace(/\/$/, '');
    this.etats = { ...ETATS_PAR_DEFAUT, ...(conf.etats || {}) };
    this.alarmes = conf.alarmes || {};
    this.lecteur = new Lecteur(conf.source);
    this.connecte = false;
    this.precedent = {};
    this.file = [];
    this.envoiEnCours = false;
    this.periodeComptageMs = Number(conf.periodeComptageMs ?? 10_000);
    this.dernierComptage = 0;
  }

  convertirEtat(brut) {
    if (brut === undefined || brut === null) return undefined;
    if (typeof brut === 'boolean') return brut ? 'MARCHE' : 'ARRET';
    if (typeof brut === 'string' && ETATS_VALIDES.includes(brut.toUpperCase())) return brut.toUpperCase();
    const e = this.etats[String(brut)];
    if (!ETATS_VALIDES.includes(e)) {
      log('WARN', `[${this.nom}] valeur d'état ${brut} non prévue dans « etats » → ignorée`);
      return undefined;
    }
    return e;
  }

  convertirAlarme(brut) {
    if (brut === undefined || brut === null) return undefined;
    if (brut === 0 || brut === '' || brut === false) return '';
    return String(this.alarmes[String(brut)] ?? (typeof brut === 'number' ? `A${brut}` : brut)).slice(0, 50);
  }

  async cycle() {
    if (!this.connecte) {
      try {
        await this.lecteur.connecter();
        this.connecte = true;
        log('INFO', `[${this.nom}] automate connecté`);
      } catch (e) {
        log('WARN', `[${this.nom}] automate injoignable : ${e.message}`);
        await this.lecteur.fermer().catch(() => {});
        return;
      }
    }

    let v;
    try {
      v = await this.lecteur.lire();
    } catch (e) {
      log('WARN', `[${this.nom}] lecture impossible : ${e.message} — reconnexion au prochain cycle`);
      this.connecte = false;
      await this.lecteur.fermer().catch(() => {});
      return;
    }

    const horodatage = new Date().toISOString();
    const etat = this.convertirEtat(v.etat);
    const alarme = this.convertirAlarme(v.alarme);

    // Compteurs d'abord (pièces produites avant un éventuel arrêt), puis l'état.
    // Les compteurs sont regroupés (periodeComptageMs, 10 s par défaut) sauf lors d'un changement d'état.
    const changementEtat = etat && etat !== this.precedent.etat;
    const comptageDu = changementEtat || Date.now() - this.dernierComptage >= this.periodeComptageMs;
    const totaux = {};
    if (comptageDu) {
      if (v.totalBonnes !== undefined && v.totalBonnes !== this.precedent.totalBonnes) totaux.totalBonnes = Number(v.totalBonnes);
      if (v.totalRebuts !== undefined && v.totalRebuts !== this.precedent.totalRebuts) totaux.totalRebuts = Number(v.totalRebuts);
    }
    if (Object.keys(totaux).length) {
      this.dernierComptage = Date.now();
      const donnees = v.donnees && Object.keys(v.donnees).length ? v.donnees : undefined;
      this.file.push({ horodatage, ...totaux, ...(donnees ? { donnees } : {}) });
    }

    const s = {};
    if (etat && etat !== this.precedent.etat) s.etat = etat;
    // Pas d'« acquittement » envoyé à la première lecture si aucune alarme n'est active
    if (alarme !== undefined && alarme !== this.precedent.alarme && !(alarme === '' && this.precedent.alarme === undefined)) s.alarme = alarme;
    if (Object.keys(s).length) {
      this.file.push({ horodatage, ...s });
      log('INFO', `[${this.nom}] ${s.etat ? `état ${s.etat}` : ''}${s.alarme ? ` alarme « ${s.alarme} »` : s.alarme === '' ? ' alarme acquittée' : ''}`);
    }

    this.precedent = {
      etat: etat ?? this.precedent.etat,
      alarme: alarme ?? this.precedent.alarme,
      totalBonnes: 'totalBonnes' in totaux || this.precedent.totalBonnes === undefined ? v.totalBonnes : this.precedent.totalBonnes,
      totalRebuts: 'totalRebuts' in totaux || this.precedent.totalRebuts === undefined ? v.totalRebuts : this.precedent.totalRebuts,
    };

    if (this.file.length > TAILLE_MAX_FILE) {
      const perdus = this.file.length - TAILLE_MAX_FILE;
      this.file.splice(0, perdus);
      log('WARN', `[${this.nom}] file pleine : ${perdus} signaux anciens abandonnés`);
    }
    await this.envoyer();
  }

  async envoyer() {
    if (this.envoiEnCours) return;
    this.envoiEnCours = true;
    try {
      do {
        const lot = this.file.slice(0, TAILLE_LOT);   // lot vide = signe de vie
        const rep = await fetch(`${this.erpUrl}/iot/signaux`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Machine-Token': this.jeton },
          body: JSON.stringify({ signaux: lot }),
          signal: AbortSignal.timeout(10_000),
        });
        if (rep.status === 401) {
          log('ERROR', `[${this.nom}] jeton refusé par l'ERP (${(await rep.json().catch(() => ({}))).message || 401}) — vérifier la configuration`);
          return;
        }
        if (rep.status === 400) {
          // Lot rejeté par la validation : on l'écarte pour ne pas bloquer la file
          log('ERROR', `[${this.nom}] lot rejeté : ${JSON.stringify((await rep.json().catch(() => ({}))).message)}`);
          this.file.splice(0, lot.length);
          continue;
        }
        if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
        this.file.splice(0, lot.length);
        if (lot.length) {
          const b = await rep.json();
          if (b.arretsOuverts || b.arretsFermes) log('INFO', `[${this.nom}] ERP : ${b.arretsOuverts} arrêt(s) ouvert(s), ${b.arretsFermes} fermé(s)`);
        }
      } while (this.file.length > 0);
    } catch (e) {
      log('WARN', `[${this.nom}] ERP injoignable (${e.message}) — ${this.file.length} signal(aux) en attente`);
    } finally {
      this.envoiEnCours = false;
    }
  }

  async arreter() { await this.lecteur.fermer().catch(() => {}); }
}

// ── Programme principal ─────────────────────────────────────────────────────

async function main() {
  const fichier = path.resolve(process.argv[2] || 'config.json');
  const config = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  const periodeMs = Math.max(500, Number(config.periodeMs || 2000));
  const machines = (config.machines || []).filter((m) => m.actif !== false).map((m) => new MachineConnectee(m, config.erpUrl));
  if (!machines.length) throw new Error('Aucune machine dans la configuration');

  log('INFO', `Passerelle démarrée : ${machines.length} machine(s), cycle ${periodeMs} ms, ERP ${config.erpUrl}`);

  let arret = false;
  const boucle = async (m) => {
    while (!arret) {
      const debut = Date.now();
      await m.cycle();
      await new Promise((ok) => setTimeout(ok, Math.max(0, periodeMs - (Date.now() - debut))));
    }
  };
  const taches = machines.map(boucle);

  const quitter = async () => {
    if (arret) return;
    arret = true;
    log('INFO', 'Arrêt de la passerelle…');
    await Promise.all(machines.map((m) => m.arreter()));
    process.exit(0);
  };
  process.on('SIGINT', quitter);
  process.on('SIGTERM', quitter);
  await Promise.all(taches);
}

if (require.main === module) {
  main().catch((e) => { log('ERROR', e.message); process.exit(1); });
}

module.exports = { MachineConnectee, LecteurOpcUa, LecteurModbus };
