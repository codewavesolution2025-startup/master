import { useState, useEffect } from 'react';
import {
  useSupervision, useEvenementsMachine, useSimulateur, usePiloterSimulateur,
  useCreerConnexion, useModifierConnexion, useRegenererJeton,
} from '../../hooks/useIot';
import { useMachines } from '../../hooks/useRessources';
import { Table, Badge, Button, Modal, Select, FormField, Input, KpiCard } from '../../components/ui';
import InsightsProduction from './InsightsProduction';
import InsightsMaintenance from './InsightsMaintenance';

// ═══════════════════════════════════════════════════════════════════════════
// Supervision machines : état temps réel remonté par les automates
// (passerelle OPC UA / Modbus, envoi HTTP, ou simulateur)
// ═══════════════════════════════════════════════════════════════════════════

const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

const ETATS: Record<string, { libelle: string; couleur: string; fond: string; variant: any }> = {
  MARCHE:     { libelle: 'En marche',  couleur: '#4ADE80', fond: 'rgba(34,197,94,0.08)',  variant: 'success' },
  ARRET:      { libelle: 'À l\'arrêt', couleur: '#FCD34D', fond: 'rgba(234,179,8,0.08)',  variant: 'warning' },
  DEFAUT:     { libelle: 'En défaut',  couleur: '#FCA5A5', fond: 'rgba(239,68,68,0.10)',  variant: 'danger' },
  HORS_LIGNE: { libelle: 'Hors ligne', couleur: '#94A3B8', fond: 'rgba(100,116,139,0.06)', variant: 'neutral' },
  INCONNU:    { libelle: 'En attente', couleur: '#94A3B8', fond: 'rgba(100,116,139,0.06)', variant: 'neutral' },
};

const PROTOCOLES = [
  { value: 'SIMULATEUR', label: 'Simulateur (démo)' },
  { value: 'OPC_UA', label: 'OPC UA (via passerelle)' },
  { value: 'MODBUS_TCP', label: 'Modbus TCP (via passerelle)' },
  { value: 'MQTT', label: 'MQTT (via passerelle — à venir)' },
  { value: 'HTTP', label: 'HTTP direct (automate / MES)' },
];
const libelleProtocole = (p: string) => PROTOCOLES.find(x => x.value === p)?.label.split(' (')[0] || p;

const fmtDepuis = (d: string | null, now: number) => {
  if (!d) return '';
  const s = Math.max(0, Math.round((now - new Date(d).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
};
const fmtHeure = (d: string) => new Date(d).toLocaleTimeString('fr-FR');
const fmtNb = (n: number) => Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

// ── Carte machine ───────────────────────────────────────────────────────────
function CarteMachine({ m, now, onJournal, onParametres }: { m: any; now: number; onJournal: () => void; onParametres: () => void }) {
  const e = ETATS[m.etat] || ETATS.INCONNU;
  const op = m.operation;
  const avancement = op && op.ofQuantite > 0 ? Math.min(100, (op.qteBonne / op.ofQuantite) * 100) : 0;
  const perf = m.performance1h;

  return (
    <div style={{
      background: e.fond, border: `1px solid ${e.couleur}33`, borderTop: `3px solid ${e.couleur}`,
      borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px',
      opacity: m.actif ? 1 : 0.55,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: 'monospace', color: '#4FC3F7', fontSize: '0.85rem', fontWeight: 700 }}>{m.code}</div>
          <div style={{ color: '#C4DCF0', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.nom}</div>
          <div style={{ color: '#3A6278', fontSize: '0.75rem' }}>{m.poste ? `${m.poste.code} — ${m.poste.libelle}` : 'Sans poste de charge'}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ color: e.couleur, fontWeight: 800, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: '6px', justifyContent: 'flex-end' }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: e.couleur, boxShadow: m.etat === 'MARCHE' ? `0 0 8px ${e.couleur}` : 'none' }} />
            {e.libelle}
          </div>
          {m.enLigne && m.depuis && <div style={{ color: '#5A7A90', fontSize: '0.75rem' }}>depuis {fmtDepuis(m.depuis, now)}</div>}
        </div>
      </div>

      {m.alarme && (
        <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', color: '#FCA5A5', borderRadius: '8px', padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600 }}>
          ⚠ {m.alarme}
        </div>
      )}

      {!!m.alertes?.length && (
        <div aria-label="Alertes opérationnelles" style={{ display: 'grid', gap: '5px' }}>
          {m.alertes.map((a: any) => (
            <div key={a.code} style={{
              background: a.severite === 'critical' ? 'rgba(239,68,68,0.1)' : 'rgba(251,191,36,0.08)',
              border: `1px solid ${a.severite === 'critical' ? 'rgba(239,68,68,0.25)' : 'rgba(251,191,36,0.22)'}`,
              color: a.severite === 'critical' ? '#FCA5A5' : '#FCD34D', borderRadius: '7px', padding: '6px 9px', fontSize: '0.76rem',
            }}>
              {a.severite === 'critical' ? '🚨' : '⚠'} {a.message}
            </div>
          ))}
        </div>
      )}

      <div style={{ background: 'rgba(0,0,0,0.15)', borderRadius: '8px', padding: '10px', minHeight: '54px' }}>
        {op ? (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
              <span style={{ fontFamily: 'monospace', color: '#4FC3F7' }}>{op.ofReference}</span>
              <span style={{ color: '#5A7A90' }}>{op.article}</span>
            </div>
            <div style={{ color: '#94A3B8', fontSize: '0.75rem', margin: '2px 0 6px' }}>Op. {op.numeroOp} — {op.libelle}</div>
            <div style={{ height: 6, background: 'rgba(79,195,247,0.1)', borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${avancement}%`, height: '100%', background: '#4FC3F7' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', marginTop: '4px' }}>
              <span style={{ color: '#4ADE80' }}>{fmtNb(op.qteBonne)} bonnes{op.qteRebut > 0 && <span style={{ color: '#FCA5A5' }}> · {fmtNb(op.qteRebut)} rebuts</span>}</span>
              <span style={{ color: '#5A7A90' }}>/ {fmtNb(op.ofQuantite)}</span>
            </div>
          </>
        ) : (
          <div style={{ color: '#3A6278', fontSize: '0.8rem', paddingTop: '8px', textAlign: 'center' }}>Aucune opération d'OF en cours</div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', textAlign: 'center' }}>
        <div>
          <div style={{ color: '#C4DCF0', fontWeight: 700 }}>{fmtNb(m.cadence1h)}</div>
          <div style={{ color: '#3A6278', fontSize: '0.7rem' }}>pièces / h<br />(nominal {fmtNb(m.cadenceNominale)})</div>
        </div>
        <div>
          <div style={{ color: perf == null ? '#94A3B8' : perf >= 85 ? '#4ADE80' : perf >= 60 ? '#FCD34D' : '#FCA5A5', fontWeight: 700 }}>{perf == null ? '—' : `${fmtNb(perf)} %`}</div>
          <div style={{ color: '#3A6278', fontSize: '0.7rem' }}>performance<br />dernière heure</div>
        </div>
        <div>
          <div style={{ color: m.arretsJour ? '#FCD34D' : '#C4DCF0', fontWeight: 700 }}>{m.arretsJour} · {m.arretMinJour} min</div>
          <div style={{ color: '#3A6278', fontSize: '0.7rem' }}>arrêts<br />aujourd'hui</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(79,195,247,0.08)', paddingTop: '10px', gap: '8px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
          <Badge variant={m.protocole === 'SIMULATEUR' ? 'accent' : 'info'}>{libelleProtocole(m.protocole)}</Badge>
          <span style={{ color: m.enLigne ? '#4ADE80' : '#94A3B8', fontSize: '0.72rem' }}>
            {!m.actif ? 'désactivée' : m.enLigne ? '● en ligne' : m.derniereCommunication ? `○ dernier signal il y a ${fmtDepuis(m.derniereCommunication, now)}` : '○ jamais connectée'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <Button size="sm" variant="ghost" onClick={onJournal}>Journal</Button>
          <Button size="sm" variant="ghost" onClick={onParametres}>⚙</Button>
        </div>
      </div>
    </div>
  );
}

// ── Jeton affiché une seule fois ────────────────────────────────────────────
function BlocJeton({ jeton, machine }: { jeton: string; machine: string }) {
  const [copie, setCopie] = useState(false);
  const copier = async () => {
    try { await navigator.clipboard.writeText(jeton); setCopie(true); setTimeout(() => setCopie(false), 2000); } catch { /* presse-papiers indisponible */ }
  };
  return (
    <div>
      <p style={{ color: '#C4DCF0', margin: '0 0 8px' }}>Jeton de la machine <b>{machine}</b> — il ne sera plus affiché, recopiez-le dans la configuration de la passerelle :</p>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <code style={{ flex: 1, background: 'rgba(0,0,0,0.3)', padding: '8px 10px', borderRadius: '6px', color: '#4ADE80', fontSize: '0.8rem', wordBreak: 'break-all' }}>{jeton}</code>
        <Button size="sm" variant="secondary" onClick={copier}>{copie ? '✓ Copié' : 'Copier'}</Button>
      </div>
      <p style={{ color: '#3A6278', fontSize: '0.78rem', margin: '10px 0 0' }}>
        La passerelle envoie les signaux à <code>POST /api/v1/iot/signaux</code> avec l'en-tête <code>X-Machine-Token</code>.
      </p>
    </div>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────
export default function SupervisionPage() {
  const { data, isLoading } = useSupervision();
  const { data: simu } = useSimulateur();
  const piloter = usePiloterSimulateur();
  const creer = useCreerConnexion();
  const modifier = useModifierConnexion();
  const regenerer = useRegenererJeton();
  const { data: machines } = useMachines();

  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const [journal, setJournal] = useState<any>(null);
  const { data: evenements, isLoading: chargementJournal } = useEvenementsMachine(journal?.machineId);

  const vide = {
    machineId: '', protocole: 'SIMULATEUR', adresse: '', cadenceNominale: '60', seuilMicroArretSec: '60',
    seuilPerformancePct: '75', seuilRebutPct: '5', seuilArretsJour: '3', actif: true,
  };
  const [formulaire, setFormulaire] = useState<null | { mode: 'creer' | 'modifier'; connexionId?: string; code?: string }>(null);
  const [form, setForm] = useState<any>(vide);
  const [jeton, setJeton] = useState<null | { jeton: string; machine: string }>(null);
  const set = (k: string) => (v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  const liste: any[] = data?.machines || [];
  const r = data?.resume || { total: 0, marche: 0, arret: 0, defaut: 0, horsLigne: 0 };
  const alertesOperationnelles = liste.reduce((total, m) => total + (m.alertes?.length || 0), 0);
  const dejaConnectees = new Set(liste.map(m => m.machineId));
  const machineOptions = (machines || [])
    .filter((m: any) => !dejaConnectees.has(m.id))
    .map((m: any) => ({ value: m.id, label: `${m.code} — ${m.nom}` }));

  const ouvrirCreation = () => { setForm(vide); setFormulaire({ mode: 'creer' }); };
  const ouvrirParametres = (m: any) => {
    setForm({
      machineId: m.machineId, protocole: m.protocole, adresse: m.adresse || '',
      cadenceNominale: String(m.cadenceNominale), seuilMicroArretSec: String(m.seuilMicroArretSec ?? 60),
      seuilPerformancePct: String(m.seuilPerformancePct ?? 75), seuilRebutPct: String(m.seuilRebutPct ?? 5),
      seuilArretsJour: String(m.seuilArretsJour ?? 3), actif: m.actif,
    });
    setFormulaire({ mode: 'modifier', connexionId: m.connexionId, code: m.code });
  };

  const enregistrer = async () => {
    const commun = {
      protocole: form.protocole,
      adresse: form.adresse || undefined,
      cadenceNominale: Number(form.cadenceNominale),
      configuration: {
        seuilMicroArretSec: Number(form.seuilMicroArretSec || 60),
        seuilPerformancePct: Number(form.seuilPerformancePct || 75),
        seuilRebutPct: Number(form.seuilRebutPct || 5),
        seuilArretsJour: Number(form.seuilArretsJour || 3),
      },
    };
    try {
      if (formulaire?.mode === 'creer') {
        const res = await creer.mutateAsync({ machineId: form.machineId, ...commun });
        setFormulaire(null);
        if (res.protocole !== 'SIMULATEUR') setJeton({ jeton: res.jeton, machine: res.machine?.code });
      } else if (formulaire?.connexionId) {
        await modifier.mutateAsync({ id: formulaire.connexionId, data: { ...commun, adresse: form.adresse, actif: form.actif } });
        setFormulaire(null);
      }
    } catch (e) { alert(messageErreur(e)); }
  };

  const nouveauJeton = async () => {
    if (!formulaire?.connexionId) return;
    if (!confirm('Générer un nouveau jeton ? L\'ancien cessera immédiatement de fonctionner.')) return;
    try {
      const res = await regenerer.mutateAsync(formulaire.connexionId);
      setJeton({ jeton: res.jeton, machine: formulaire.code || '' });
      setFormulaire(null);
    } catch (e) { alert(messageErreur(e)); }
  };

  const nbSimulees = liste.filter(m => m.protocole === 'SIMULATEUR' && m.actif).length;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Supervision machines</h1>
          <p className="page-subtitle">État temps réel remonté par les automates — les arrêts et le comptage alimentent les OF et le TRS</p>
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <Button variant={simu?.actif ? 'danger' : 'secondary'} disabled={piloter.isPending}
            onClick={async () => { try { await piloter.mutateAsync(!simu?.actif); } catch (e) { alert(messageErreur(e)); } }}>
            {simu?.actif ? '■ Arrêter le simulateur' : '▶ Démarrer le simulateur'}
          </Button>
          <Button onClick={ouvrirCreation}>+ Connecter une machine</Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '12px', marginBottom: '20px' }}>
        <KpiCard label="En marche" value={r.marche} unit={`/ ${r.total}`} variant="success" icon="🟢" />
        <KpiCard label="À l'arrêt" value={r.arret} variant={r.arret ? 'warning' : 'neutral'} icon="🟡" />
        <KpiCard label="En défaut" value={r.defaut} variant={r.defaut ? 'danger' : 'neutral'} icon="🔴" />
        <KpiCard label="Hors ligne" value={r.horsLigne} variant="neutral" icon="⚪" />
        <KpiCard label="Alertes opérationnelles" value={alertesOperationnelles} variant={alertesOperationnelles ? 'warning' : 'success'} icon="⚠️" />
      </div>

      {simu?.actif && (
        <div style={{ background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.2)', color: '#A78BFA', borderRadius: '8px', padding: '8px 12px', fontSize: '0.82rem', marginBottom: '16px' }}>
          Simulateur actif : {nbSimulees} machine(s) en protocole « Simulateur » produisent des données fictives (cycle {simu.periodeSec} s). Les arrêts qu'il crée sont réels dans la base.
        </div>
      )}

      <InsightsProduction />
      <InsightsMaintenance />

      {isLoading ? (
        <div style={{ color: '#3A6278', padding: '40px', textAlign: 'center' }}>Chargement…</div>
      ) : liste.length === 0 ? (
        <div style={{ border: '1px dashed rgba(79,195,247,0.2)', borderRadius: '12px', padding: '40px', textAlign: 'center', color: '#5A7A90' }}>
          <div style={{ fontSize: '2rem', marginBottom: '8px' }}>🔌</div>
          <div style={{ color: '#C4DCF0', fontWeight: 600, marginBottom: '6px' }}>Aucune machine connectée</div>
          <div style={{ fontSize: '0.85rem', marginBottom: '16px' }}>Connectez une machine en mode « Simulateur » pour voir la supervision fonctionner, puis passez à un vrai automate via la passerelle.</div>
          <Button onClick={ouvrirCreation}>+ Connecter une machine</Button>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '16px' }}>
          {liste.map(m => (
            <CarteMachine key={m.connexionId} m={m} now={now} onJournal={() => setJournal(m)} onParametres={() => ouvrirParametres(m)} />
          ))}
        </div>
      )}

      {/* Journal des signaux */}
      {journal && (
        <Modal title={`Journal des signaux — ${journal.code}`} onClose={() => setJournal(null)} width="820px">
          <Table loading={chargementJournal} data={(evenements || []).map((e: any) => ({ ...e, id: String(e.id) }))} emptyText="Aucun signal reçu"
            columns={[
              { key: 'h', header: 'Heure', width: '100px', render: (e: any) => <span style={{ fontFamily: 'monospace', color: '#5A7A90', fontSize: '0.8rem' }}>{fmtHeure(e.horodatage)}</span> },
              { key: 't', header: 'Type', width: '110px', render: (e: any) => <Badge variant={e.type === 'ETAT' ? 'info' : e.type === 'COMPTAGE' ? 'success' : e.type === 'ALARME' ? 'danger' : 'neutral'}>{e.type}</Badge> },
              { key: 'v', header: 'Valeur',
                render: (e: any) => (
                  <span style={{ color: '#C4DCF0', fontSize: '0.85rem' }}>
                    {e.etat && <span style={{ color: ETATS[e.etat]?.couleur, fontWeight: 600 }}>{ETATS[e.etat]?.libelle || e.etat} </span>}
                    {e.codeAlarme && <span style={{ color: '#FCA5A5' }}>⚠ {e.codeAlarme} </span>}
                    {e.quantiteBonne != null && <span style={{ color: '#4ADE80' }}>+{fmtNb(e.quantiteBonne)} bonnes </span>}
                    {e.quantiteRebut != null && <span style={{ color: '#FCA5A5' }}>+{fmtNb(e.quantiteRebut)} rebuts </span>}
                    {e.donnees && <span style={{ color: '#5A7A90', fontSize: '0.75rem' }}>{Object.entries(e.donnees).filter(([, v]) => v !== undefined).map(([k, v]) => `${k} = ${typeof v === 'number' ? fmtNb(v) : v}`).join(' · ')}</span>}
                  </span>
                ) },
            ]}
          />
        </Modal>
      )}

      {/* Connexion / paramètres */}
      {formulaire && (
        <Modal title={formulaire.mode === 'creer' ? 'Connecter une machine' : `Paramètres de connexion — ${formulaire.code}`} onClose={() => setFormulaire(null)} width="600px">
          {formulaire.mode === 'creer' && (
            <FormField label="Machine" required>
              <Select value={form.machineId} onChange={set('machineId')} options={machineOptions}
                placeholder={machineOptions.length ? 'Sélectionner…' : 'Toutes les machines sont déjà connectées'} />
            </FormField>
          )}
          <FormField label="Protocole" required>
            <Select value={form.protocole} onChange={set('protocole')} options={PROTOCOLES} />
          </FormField>
          {form.protocole !== 'SIMULATEUR' && (
            <FormField label="Adresse de l'automate">
              <Input value={form.adresse} onChange={set('adresse')}
                placeholder={form.protocole === 'OPC_UA' ? 'opc.tcp://192.168.1.20:4840' : form.protocole === 'MODBUS_TCP' ? '192.168.1.20:502' : form.protocole === 'MQTT' ? 'mqtt://broker:1883/atelier/machine1' : ''} />
            </FormField>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' }}>
            <FormField label="Cadence nominale (pièces / h)" required>
              <Input value={form.cadenceNominale} onChange={set('cadenceNominale')} type="number" />
            </FormField>
            <FormField label="Seuil micro-arrêt (s)">
              <Input value={form.seuilMicroArretSec} onChange={set('seuilMicroArretSec')} type="number" />
            </FormField>
            <FormField label="Alerte cadence sous (%)">
              <Input value={form.seuilPerformancePct} onChange={set('seuilPerformancePct')} type="number" min="1" max="100" />
            </FormField>
            <FormField label="Alerte taux de rebut (%)">
              <Input value={form.seuilRebutPct} onChange={set('seuilRebutPct')} type="number" min="0.1" max="100" step="0.1" />
            </FormField>
            <FormField label="Alerte après arrêts / jour">
              <Input value={form.seuilArretsJour} onChange={set('seuilArretsJour')} type="number" min="1" />
            </FormField>
          </div>
          {formulaire.mode === 'modifier' && (
            <label style={{ display: 'flex', gap: '8px', alignItems: 'center', color: '#C4DCF0', fontSize: '0.85rem', margin: '4px 0 12px' }}>
              <input type="checkbox" checked={form.actif} onChange={e => set('actif')(e.target.checked)} /> Connexion active
            </label>
          )}
          <p style={{ color: '#3A6278', fontSize: '0.78rem', margin: '0 0 12px' }}>
            Un arrêt de l'automate plus court que le seuil n'est pas enregistré comme arrêt (il reste une perte de performance).
            Un défaut ouvre un arrêt « Panne machine » ; un arrêt simple ouvre un arrêt « non qualifié » à préciser dans Arrêts machine.
            Les alertes de cadence attendent 15 min d'observation, celles de rebut un échantillon de 10 pièces. Elles ne commandent pas la machine.
          </p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              {formulaire.mode === 'modifier' && form.protocole !== 'SIMULATEUR' && (
                <Button variant="ghost" onClick={nouveauJeton} disabled={regenerer.isPending}>🔑 Nouveau jeton</Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '10px' }}>
              <Button variant="ghost" onClick={() => setFormulaire(null)}>Annuler</Button>
              <Button disabled={creer.isPending || modifier.isPending || (formulaire.mode === 'creer' && !form.machineId) || !(Number(form.cadenceNominale) > 0)}
                onClick={enregistrer}>{formulaire.mode === 'creer' ? 'Connecter' : 'Enregistrer'}</Button>
            </div>
          </div>
        </Modal>
      )}

      {jeton && (
        <Modal title="Jeton de la passerelle" onClose={() => setJeton(null)} width="620px">
          <BlocJeton jeton={jeton.jeton} machine={jeton.machine} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '16px' }}>
            <Button onClick={() => setJeton(null)}>J'ai recopié le jeton</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
