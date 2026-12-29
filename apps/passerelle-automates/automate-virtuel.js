#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';

// ═══════════════════════════════════════════════════════════════════════════
// Automate virtuel — pour tester la passerelle sans matériel
//
// Simule une machine (marche / arrêt / défaut, comptage de pièces) et expose
// ses variables comme un vrai automate :
//   - serveur OPC UA : opc.tcp://localhost:4840   (nœuds ns=1;s=Machine.Etat, …)
//   - serveur Modbus TCP : localhost:5020         (registres de maintien 0 à 6)
//
// Utilisation : node automate-virtuel.js [cadence pièces/h, défaut 600]
//
// Table des variables (identique pour les deux protocoles) :
//   Etat            0 = arrêt, 1 = marche, 2 = défaut      Modbus HR 0
//   Alarme          0 = aucune, sinon code (ex. 205)        Modbus HR 1
//   CompteurBonnes  UInt32 cumulé                            Modbus HR 2-3 (mot fort d'abord)
//   CompteurRebuts  UInt32 cumulé                            Modbus HR 4-5
//   Temperature     °C × 10 en Modbus (HR 6), Double en OPC UA
// ═══════════════════════════════════════════════════════════════════════════

const cadence = Number(process.argv[2] || 600);
const PORT_OPCUA = Number(process.env.PORT_OPCUA || 4840);
const PORT_MODBUS = Number(process.env.PORT_MODBUS || 5020);

const m = { etat: 1, alarme: 0, bonnes: 0, rebuts: 0, temperature: 40, reste: 0, reliquat: 0 };
const ALARMES = [101, 205, 310, 412, 530];

// Machine simulée : un pas par seconde
setInterval(() => {
  if (m.etat === 1) {
    const p = (cadence / 3600) * (0.85 + Math.random() * 0.15) + m.reliquat;
    const n = Math.floor(p); m.reliquat = p - n;
    for (let i = 0; i < n; i++) (Math.random() < 0.03 ? m.rebuts++ : m.bonnes++);
    m.temperature = Math.min(80, m.temperature + Math.random() * 0.3);
    const t = Math.random();
    if (t < 0.003) { m.etat = 2; m.alarme = ALARMES[Math.floor(Math.random() * ALARMES.length)]; m.reste = 60 + Math.random() * 120; }
    else if (t < 0.012) { m.etat = 0; m.reste = 5 + Math.random() * 90; }
  } else {
    m.temperature = Math.max(20, m.temperature - 0.2);
    if (--m.reste <= 0) { m.etat = 1; m.alarme = 0; }
  }
}, 1000);

// Affichage console toutes les 10 s
setInterval(() => {
  const libelle = ['ARRÊT ', 'MARCHE', 'DÉFAUT'][m.etat];
  console.log(`${new Date().toLocaleTimeString('fr-FR')}  ${libelle}  alarme=${m.alarme}  bonnes=${m.bonnes}  rebuts=${m.rebuts}  T=${m.temperature.toFixed(1)}°C`);
}, 10_000);

// Commandes clavier pour provoquer des situations : a = arrêt, d = défaut, m = marche, r = remise à zéro compteurs
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.on('data', (k) => {
    const c = k.toString();
    if (c === '\u0003') process.exit(0);
    if (c === 'a') { m.etat = 0; m.reste = 1e9; console.log('→ arrêt forcé (m pour relancer)'); }
    if (c === 'd') { m.etat = 2; m.alarme = 530; m.reste = 1e9; console.log('→ défaut forcé E530 (m pour relancer)'); }
    if (c === 'm') { m.etat = 1; m.alarme = 0; console.log('→ marche'); }
    if (c === 'r') { m.bonnes = 0; m.rebuts = 0; console.log('→ compteurs remis à zéro'); }
  });
  console.log('Touches : a = arrêt, d = défaut, m = marche, r = RAZ compteurs, Ctrl+C = quitter');
}

// ── Serveur OPC UA ──────────────────────────────────────────────────────────
async function demarrerOpcUa() {
  let opcua;
  try { opcua = require('node-opcua'); } catch { console.log('node-opcua absent : serveur OPC UA non démarré (npm install node-opcua)'); return; }
  const { OPCUAServer, Variant, DataType } = opcua;
  const server = new OPCUAServer({ port: PORT_OPCUA, resourcePath: '', buildInfo: { productName: 'AutomateVirtuel' } });
  await server.initialize();
  const ns = server.engine.addressSpace.getOwnNamespace();
  const dossier = ns.addObject({ organizedBy: server.engine.addressSpace.rootFolder.objects, browseName: 'Machine' });
  const variable = (nom, type, lire) => ns.addVariable({
    componentOf: dossier, browseName: nom, nodeId: `s=Machine.${nom}`, dataType: type, minimumSamplingInterval: 500,
    value: { get: () => new Variant({ dataType: DataType[type], value: lire() }) },
  });
  variable('Etat', 'Int16', () => m.etat);
  variable('Alarme', 'Int16', () => m.alarme);
  variable('CompteurBonnes', 'UInt32', () => m.bonnes);
  variable('CompteurRebuts', 'UInt32', () => m.rebuts);
  variable('Temperature', 'Double', () => Math.round(m.temperature * 10) / 10);
  await server.start();
  console.log(`OPC UA   : ${server.getEndpointUrl()}   (ns=1;s=Machine.Etat, …)`);
}

// ── Serveur Modbus TCP ──────────────────────────────────────────────────────
function demarrerModbus() {
  let ModbusRTU;
  try { ModbusRTU = require('modbus-serial'); } catch { console.log('modbus-serial absent : serveur Modbus non démarré'); return; }
  const registre = (a) => {
    switch (a) {
      case 0: return m.etat;
      case 1: return m.alarme;
      case 2: return Math.floor(m.bonnes / 65536) & 0xffff;
      case 3: return m.bonnes & 0xffff;
      case 4: return Math.floor(m.rebuts / 65536) & 0xffff;
      case 5: return m.rebuts & 0xffff;
      case 6: return Math.round(m.temperature * 10);
      default: return 0;
    }
  };
  const vecteur = {
    getHoldingRegister: (a) => registre(a),
    getInputRegister: (a) => registre(a),
    getCoil: () => m.etat === 1,
    setRegister: () => {}, setCoil: () => {},
  };
  const serveur = new ModbusRTU.ServerTCP(vecteur, { host: '0.0.0.0', port: PORT_MODBUS, unitID: 1 });
  serveur.on('socketError', (e) => console.log('Modbus :', e.message));
  console.log(`Modbus   : localhost:${PORT_MODBUS} unité 1  (HR 0 = état, 1 = alarme, 2-3 = bonnes, 4-5 = rebuts, 6 = T×10)`);
}

console.log(`Automate virtuel — cadence ${cadence} pièces/h`);
demarrerModbus();
demarrerOpcUa().catch((e) => console.log('OPC UA :', e.message));
