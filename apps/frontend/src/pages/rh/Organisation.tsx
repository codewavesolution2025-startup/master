import { useState, useEffect, useCallback, useMemo, ReactNode, CSSProperties } from 'react';
import api from '../../services/api';

// ═══════════════════════════════════════════════════════════════════════════
// RH — Organisation : qui fait quoi, où, sur quelle machine, dans quel magasin
//  Plan du jour · Habilitations (matrice) · Affectations · Équipes · Activité
//  + fiche employé
// ═══════════════════════════════════════════════════════════════════════════

export const sc = {
  bg: '#080F1C', card: '#111E2E', card2: 'rgba(255,255,255,0.025)', border: 'rgba(79,195,247,0.10)',
  text: '#E8F4FD', muted: '#4A6880', muted2: '#7A9AB5', blue: '#4FC3F7',
  vert: '#34D399', jaune: '#FCD34D', orange: '#FB923C', rouge: '#F87171', violet: '#A78BFA',
};

export const NIVEAUX: Record<string, { label: string; court: string; couleur: string }> = {
  APPRENTI: { label: 'Apprenti', court: 'A', couleur: sc.jaune },
  AUTONOME: { label: 'Autonome', court: 'AU', couleur: sc.blue },
  EXPERT: { label: 'Expert', court: 'E', couleur: sc.vert },
  FORMATEUR: { label: 'Formateur', court: 'F', couleur: sc.violet },
};
export const ROLES: Record<string, string> = {
  OPERATEUR: 'Opérateur', REGLEUR: 'Régleur', CHEF_EQUIPE: 'Chef d\'équipe', CONTROLEUR: 'Contrôleur',
  MAGASINIER: 'Magasinier', CARISTE: 'Cariste', MAINTENANCE: 'Maintenance', RESPONSABLE: 'Responsable',
};
const TYPES_RESSOURCE: Record<string, { label: string; icone: string }> = {
  POSTE: { label: 'Poste', icone: '🛠️' }, MACHINE: { label: 'Machine', icone: '⚙️' },
  MAGASIN: { label: 'Magasin', icone: '📦' }, ATELIER: { label: 'Atelier', icone: '🏭' },
};
const JOUR: Record<string, { label: string; couleur: string }> = {
  PRESENT: { label: 'Présent', couleur: sc.vert }, PREVU: { label: 'Prévu', couleur: sc.muted2 },
  ABSENT: { label: 'Absent', couleur: sc.rouge }, REPOS: { label: 'Repos', couleur: sc.muted },
};
const JOURS_SEMAINE = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

const auj = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const decaler = (date: string, jours: number) => {
  const d = new Date(`${date}T12:00:00`); d.setDate(d.getDate() + jours);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fDate = (d?: string | null) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('fr-FR') : '—');
const fHeure = (d?: string | null) => (d ? new Date(d).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const msgErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : (m?.message || m || 'Erreur');
};

/** Appel qui peut être refusé (409 confirmable) : demande confirmation puis relance avec forcer */
async function avecConfirmation<T>(appel: (forcer: boolean) => Promise<T>): Promise<T | null> {
  try { return await appel(false); } catch (e: any) {
    const d = e?.response?.data;
    const conf = e?.response?.status === 409 && (d?.confirmable || d?.message?.confirmable);
    if (!conf) { alert(msgErreur(e)); return null; }
    const texte = typeof d.message === 'string' ? d.message : d.message?.message;
    if (!window.confirm(`⚠️ ${texte}\n\nContinuer quand même ?`)) return null;
    try { return await appel(true); } catch (e2) { alert(msgErreur(e2)); return null; }
  }
}

// ── Composants de base ──────────────────────────────────────────────────────
export const Card = ({ children, style = {} }: { children: ReactNode; style?: CSSProperties }) => (
  <div style={{ background: sc.card, border: `1px solid ${sc.border}`, borderRadius: 12, padding: 16, ...style }}>{children}</div>
);
export const Badge = ({ label, color, title }: { label: ReactNode; color?: string; title?: string }) => (
  <span title={title} style={{
    fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 4, background: `${color || sc.blue}1F`,
    color: color || sc.blue, textTransform: 'uppercase', whiteSpace: 'nowrap', letterSpacing: '0.03em',
  }}>{label}</span>
);
const Titre = ({ children, droite }: { children: ReactNode; droite?: ReactNode }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 10 }}>
    <h2 style={{ fontSize: 11, fontWeight: 700, color: sc.text, textTransform: 'uppercase', letterSpacing: '0.07em', margin: 0 }}>{children}</h2>
    {droite}
  </div>
);
const champ: CSSProperties = {
  background: 'rgba(255,255,255,0.03)', border: `1px solid ${sc.border}`, borderRadius: 8, padding: '7px 10px',
  color: sc.text, fontFamily: 'inherit', fontSize: 12, outline: 'none', minWidth: 0,
};
const Btn = ({ children, onClick, primaire, danger, petit, disabled, title }: any) => (
  <button title={title} disabled={disabled} onClick={onClick} style={{
    padding: petit ? '3px 9px' : '7px 14px', borderRadius: 8, fontFamily: 'inherit', fontWeight: 600,
    fontSize: petit ? 11 : 12, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, whiteSpace: 'nowrap',
    background: primaire ? sc.blue : danger ? 'rgba(248,113,113,0.10)' : 'rgba(79,195,247,0.06)',
    color: primaire ? '#04121F' : danger ? sc.rouge : sc.blue,
    border: `1px solid ${primaire ? sc.blue : danger ? 'rgba(248,113,113,0.3)' : 'rgba(79,195,247,0.18)'}`,
  }}>{children}</button>
);
const Label = ({ children }: { children: ReactNode }) => (
  <div style={{ fontSize: 10, color: sc.muted2, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 5, fontWeight: 600 }}>{children}</div>
);
const Champ = ({ label, children }: { label: string; children: ReactNode }) => <div><Label>{label}</Label>{children}</div>;

export function Modal({ titre, onClose, children, largeur = 560, pied }: { titre: ReactNode; onClose: () => void; children: ReactNode; largeur?: number; pied?: ReactNode }) {
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)', display: 'flex',
      alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16,
    }}>
      <div style={{ background: sc.card, border: `1px solid ${sc.border}`, borderRadius: 14, width: largeur, maxWidth: '100%', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: `1px solid ${sc.border}` }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: sc.text, margin: 0 }}>{titre}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: sc.muted2, fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ padding: 20, overflowY: 'auto' }}>{children}</div>
        {pied && <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: '12px 20px', borderTop: `1px solid ${sc.border}` }}>{pied}</div>}
      </div>
    </div>
  );
}

const NiveauBadge = ({ niveau, expiree }: { niveau?: string | null; expiree?: boolean }) => {
  if (!niveau) return <Badge label="Non habilité" color={sc.rouge} />;
  const n = NIVEAUX[niveau];
  return <Badge label={expiree ? `${n?.label} · expirée` : n?.label} color={expiree ? sc.rouge : n?.couleur} />;
};

// ── Référentiels partagés ───────────────────────────────────────────────────
export function useReferentiels() {
  const [ref, setRef] = useState<any>(null);
  const charger = useCallback(() => api.get('/rh/referentiels').then((r) => setRef(r.data)).catch(() => setRef(null)), []);
  useEffect(() => { charger(); }, [charger]);
  return { ref, recharger: charger };
}

const optionsRessources = (ref: any, type: string, siteId?: string) => {
  if (!ref) return [];
  const f = (x: any) => !siteId || x.siteId === siteId;
  if (type === 'POSTE') return ref.postes.filter(f).map((p: any) => ({ id: p.id, label: `${p.code} — ${p.libelle}` }));
  if (type === 'MACHINE') return ref.machines.filter(f).map((m: any) => ({ id: m.id, label: `${m.code} — ${m.nom}${m.posteCode ? ` (${m.posteCode})` : ''}` }));
  if (type === 'MAGASIN') return ref.magasins.filter(f).map((m: any) => ({ id: m.id, label: `${m.code} — ${m.nom}` }));
  return ref.ateliers.filter(f).map((a: any) => ({ id: a.id, label: `${a.code} — ${a.nom}` }));
};
const cleRessource: Record<string, string> = { POSTE: 'posteChargeId', MACHINE: 'machineId', MAGASIN: 'magasinId', ATELIER: 'atelierId' };

// ═══════════════════════════════════════════════════════════════════════════
// Modale : affecter une personne (avec candidats habilités)
// ═══════════════════════════════════════════════════════════════════════════
export function AffectationModal({ refs: ref, initial, onClose, onOk }: { refs: any; initial?: any; onClose: () => void; onOk: () => void }) {
  const edition = !!initial?.id;
  const [f, setF] = useState<any>(() => ({
    type: initial?.type || 'MACHINE', ressourceId: initial?.ressourceId || '', employeId: initial?.employeId || '',
    role: initial?.role || 'OPERATEUR', equipeId: initial?.equipeId || '', dateDebut: initial?.dateDebut || auj(),
    dateFin: initial?.dateFin || '', principale: initial?.principale ?? false, commentaire: initial?.commentaire || '',
  }));
  const [candidats, setCandidats] = useState<any[] | null>(null);
  const maj = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));

  useEffect(() => {
    setCandidats(null);
    if (edition || !f.ressourceId || f.type === 'ATELIER') return;
    api.get('/rh/candidats', { params: { [cleRessource[f.type]]: f.ressourceId, date: f.dateDebut } })
      .then((r) => setCandidats(r.data)).catch(() => setCandidats([]));
  }, [f.type, f.ressourceId, f.dateDebut, edition]);

  const enregistrer = async () => {
    if (edition) {
      try {
        await api.put(`/rh/affectations/${initial.id}`, {
          role: f.role, equipeId: f.equipeId || null, dateDebut: f.dateDebut, dateFin: f.dateFin || null,
          principale: f.principale, commentaire: f.commentaire || undefined,
        });
        onOk();
      } catch (e) { alert(msgErreur(e)); }
      return;
    }
    if (!f.employeId || !f.ressourceId) { alert('Choisissez la personne et la ressource'); return; }
    const res = await avecConfirmation((forcer) => api.post('/rh/affectations', {
      employeId: f.employeId, [cleRessource[f.type]]: f.ressourceId, role: f.role, equipeId: f.equipeId || undefined,
      dateDebut: f.dateDebut, dateFin: f.dateFin || undefined, principale: f.principale, commentaire: f.commentaire || undefined, forcer,
    }));
    if (res) {
      const av = (res as any).data?.avertissements;
      if (av?.length) alert(`Affectation enregistrée.\n\n${av.map((a: string) => '• ' + a).join('\n')}`);
      onOk();
    }
  };

  return (
    <Modal titre={edition ? `Modifier l'affectation — ${initial.prenom} ${initial.nom}` : 'Affecter une personne'} onClose={onClose} largeur={640}
      pied={<><Btn onClick={onClose}>Annuler</Btn><Btn primaire onClick={enregistrer}>Enregistrer</Btn></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {!edition && <>
          <Champ label="Type de ressource">
            <select style={{ ...champ, width: '100%' }} value={f.type} onChange={(e) => setF((x: any) => ({ ...x, type: e.target.value, ressourceId: '' }))}>
              {Object.entries(TYPES_RESSOURCE).map(([k, v]) => <option key={k} value={k}>{v.icone} {v.label}</option>)}
            </select>
          </Champ>
          <Champ label="Ressource *">
            <select style={{ ...champ, width: '100%' }} value={f.ressourceId} onChange={(e) => maj('ressourceId', e.target.value)}>
              <option value="">— choisir —</option>
              {optionsRessources(ref, f.type).map((o: any) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </Champ>
          <div style={{ gridColumn: '1 / -1' }}>
            <Champ label="Personne *">
              <select style={{ ...champ, width: '100%' }} value={f.employeId} onChange={(e) => maj('employeId', e.target.value)}>
                <option value="">— choisir —</option>
                {(ref?.employes || []).map((e: any) => <option key={e.id} value={e.id}>{e.nom} {e.prenom} · {e.matricule} · {e.poste}</option>)}
              </select>
            </Champ>
          </div>
          {candidats && (
            <div style={{ gridColumn: '1 / -1', background: sc.card2, border: `1px solid ${sc.border}`, borderRadius: 10, padding: 10 }}>
              <Label>Personnes habilitées sur cette ressource ({candidats.length})</Label>
              {!candidats.length && <div style={{ fontSize: 12, color: sc.orange }}>Personne n'est habilité : l'affectation demandera une confirmation.</div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {candidats.map((c) => (
                  <div key={c.id} onClick={() => maj('employeId', c.id)} style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 8, cursor: 'pointer',
                    background: f.employeId === c.id ? 'rgba(79,195,247,0.12)' : 'transparent', opacity: c.disponible ? 1 : 0.55,
                  }}>
                    <span style={{ fontSize: 12, fontWeight: 600, color: sc.text, flex: 1 }}>{c.prenom} {c.nom} <span style={{ color: sc.muted }}>· {c.matricule}</span></span>
                    <NiveauBadge niveau={c.niveau} expiree={c.expiree} />
                    {c.via === 'POSTE' && <Badge label="via poste" color={sc.muted2} />}
                    {c.absence && <Badge label={c.absence} color={sc.rouge} />}
                    {c.equipeCode && <Badge label={c.equipeCode} color={c.equipeCouleur} />}
                    <span style={{ fontSize: 10, color: sc.muted2, minWidth: 120, textAlign: 'right' }}>{c.affecteA ? `Affecté : ${c.affecteA}` : 'Libre'}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>}
        <Champ label="Rôle">
          <select style={{ ...champ, width: '100%' }} value={f.role} onChange={(e) => maj('role', e.target.value)}>
            {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Champ>
        <Champ label="Équipe (sinon celle de l'employé)">
          <select style={{ ...champ, width: '100%' }} value={f.equipeId} onChange={(e) => maj('equipeId', e.target.value)}>
            <option value="">— équipe de l'employé —</option>
            {(ref?.equipes || []).filter((q: any) => q.actif).map((q: any) => <option key={q.id} value={q.id}>{q.libelle} ({q.heureDebut}–{q.heureFin})</option>)}
          </select>
        </Champ>
        <Champ label="Du"><input type="date" style={{ ...champ, width: '100%' }} value={f.dateDebut} onChange={(e) => maj('dateDebut', e.target.value)} /></Champ>
        <Champ label="Au (vide = sans fin)"><input type="date" style={{ ...champ, width: '100%' }} value={f.dateFin} onChange={(e) => maj('dateFin', e.target.value)} /></Champ>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: sc.text, gridColumn: '1 / -1' }}>
          <input type="checkbox" checked={f.principale} onChange={(e) => maj('principale', e.target.checked)} /> Affectation principale (poste habituel)
        </label>
        <div style={{ gridColumn: '1 / -1' }}>
          <Champ label="Commentaire"><input style={{ ...champ, width: '100%' }} value={f.commentaire} onChange={(e) => maj('commentaire', e.target.value)} /></Champ>
        </div>
      </div>
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Modale : habilitation
// ═══════════════════════════════════════════════════════════════════════════
export function HabilitationModal({ refs: ref, initial, onClose, onOk }: { refs: any; initial?: any; onClose: () => void; onOk: () => void }) {
  const edition = !!initial?.id;
  const [f, setF] = useState<any>(() => ({
    employeId: initial?.employeId || '', type: initial?.type || 'MACHINE', ressourceId: initial?.ressourceId || '',
    niveau: initial?.niveau || 'AUTONOME', dateObtention: initial?.dateObtention || auj(),
    dateExpiration: initial?.dateExpiration || '', validePar: initial?.validePar || '', commentaire: initial?.commentaire || '',
  }));
  const maj = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const enregistrer = async () => {
    try {
      const commun = {
        niveau: f.niveau, dateObtention: f.dateObtention, dateExpiration: f.dateExpiration || null,
        validePar: f.validePar || null, commentaire: f.commentaire || undefined,
      };
      if (edition) await api.put(`/rh/habilitations/${initial.id}`, commun);
      else {
        if (!f.employeId || !f.ressourceId) { alert('Choisissez la personne et la ressource'); return; }
        await api.post('/rh/habilitations', { ...commun, employeId: f.employeId, [cleRessource[f.type]]: f.ressourceId, dateExpiration: f.dateExpiration || undefined, validePar: f.validePar || undefined });
      }
      onOk();
    } catch (e) { alert(msgErreur(e)); }
  };
  const supprimer = async () => {
    if (!window.confirm('Retirer cette habilitation ?')) return;
    try { await api.delete(`/rh/habilitations/${initial.id}`); onOk(); } catch (e) { alert(msgErreur(e)); }
  };
  return (
    <Modal titre={edition ? `Habilitation — ${initial.prenom ?? ''} ${initial.nom ?? ''} · ${initial.ressourceCode ?? ''}` : 'Nouvelle habilitation'} onClose={onClose}
      pied={<>{edition && <div style={{ marginRight: 'auto' }}><Btn danger onClick={supprimer}>Retirer</Btn></div>}<Btn onClick={onClose}>Annuler</Btn><Btn primaire onClick={enregistrer}>Enregistrer</Btn></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        {!edition && <>
          <div style={{ gridColumn: '1 / -1' }}>
            <Champ label="Personne *">
              <select style={{ ...champ, width: '100%' }} value={f.employeId} onChange={(e) => maj('employeId', e.target.value)}>
                <option value="">— choisir —</option>
                {(ref?.employes || []).map((e: any) => <option key={e.id} value={e.id}>{e.nom} {e.prenom} · {e.matricule}</option>)}
              </select>
            </Champ>
          </div>
          <Champ label="Sur">
            <select style={{ ...champ, width: '100%' }} value={f.type} onChange={(e) => setF((x: any) => ({ ...x, type: e.target.value, ressourceId: '' }))}>
              {['MACHINE', 'POSTE', 'MAGASIN'].map((k) => <option key={k} value={k}>{TYPES_RESSOURCE[k].icone} {TYPES_RESSOURCE[k].label}</option>)}
            </select>
          </Champ>
          <Champ label="Ressource *">
            <select style={{ ...champ, width: '100%' }} value={f.ressourceId} onChange={(e) => maj('ressourceId', e.target.value)}>
              <option value="">— choisir —</option>
              {optionsRessources(ref, f.type).map((o: any) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </Champ>
        </>}
        <div style={{ gridColumn: '1 / -1' }}>
          <Label>Niveau</Label>
          <div style={{ display: 'flex', gap: 6 }}>
            {Object.entries(NIVEAUX).map(([k, n]) => (
              <button key={k} onClick={() => maj('niveau', k)} style={{
                flex: 1, padding: '8px 6px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700,
                border: `1px solid ${f.niveau === k ? n.couleur : sc.border}`, background: f.niveau === k ? `${n.couleur}22` : 'transparent', color: f.niveau === k ? n.couleur : sc.muted2,
              }}>{n.label}</button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: sc.muted, marginTop: 6 }}>Apprenti : travaille encadré · Autonome : seul · Expert : réglages et dépannage · Formateur : peut habiliter les autres</div>
        </div>
        <Champ label="Obtenue le"><input type="date" style={{ ...champ, width: '100%' }} value={f.dateObtention} onChange={(e) => maj('dateObtention', e.target.value)} /></Champ>
        <Champ label="Expire le (vide = permanente)"><input type="date" style={{ ...champ, width: '100%' }} value={f.dateExpiration} onChange={(e) => maj('dateExpiration', e.target.value)} /></Champ>
        <Champ label="Validée par">
          <select style={{ ...champ, width: '100%' }} value={f.validePar} onChange={(e) => maj('validePar', e.target.value)}>
            <option value="">—</option>
            {(ref?.employes || []).filter((e: any) => e.id !== f.employeId).map((e: any) => <option key={e.id} value={e.id}>{e.nom} {e.prenom}</option>)}
          </select>
        </Champ>
        <Champ label="Commentaire"><input style={{ ...champ, width: '100%' }} value={f.commentaire} onChange={(e) => maj('commentaire', e.target.value)} /></Champ>
      </div>
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. Plan du jour — qui est où
// ═══════════════════════════════════════════════════════════════════════════
const Personne = ({ p, onClick }: { p: any; onClick: () => void }) => {
  const hab = p.habilitation;
  const probleme = hab?.requise && (!hab.niveau || hab.expiree);
  const jour = JOUR[p.jour?.statut] || JOUR.PREVU;
  return (
    <div onClick={onClick} title={`${ROLES[p.role] || p.role}${p.jour?.detail ? ' · ' + p.jour.detail : ''}${p.equipe ? ' · ' + p.equipe.libelle + ' ' + p.equipe.horaire : ''}`} style={{
      display: 'flex', alignItems: 'center', gap: 7, padding: '5px 8px', borderRadius: 8, cursor: 'pointer',
      background: probleme ? 'rgba(248,113,113,0.08)' : 'rgba(255,255,255,0.03)',
      border: `1px solid ${probleme ? 'rgba(248,113,113,0.35)' : 'rgba(79,195,247,0.07)'}`,
      opacity: p.jour?.statut === 'ABSENT' || p.jour?.statut === 'REPOS' ? 0.55 : 1,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: jour.couleur, flexShrink: 0 }} title={jour.label} />
      <span style={{ fontSize: 12, fontWeight: 600, color: sc.text, whiteSpace: 'nowrap', textDecoration: p.jour?.statut === 'ABSENT' ? 'line-through' : 'none' }}>{p.prenom} {p.nom}</span>
      <span style={{ fontSize: 10, color: sc.muted2 }}>{ROLES[p.role] || p.role}</span>
      {p.principale && <span title="Affectation principale" style={{ fontSize: 10, color: sc.jaune }}>★</span>}
      <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
        {hab?.requise && (hab.niveau
          ? <span title={`${NIVEAUX[hab.niveau]?.label}${hab.expiree ? ' — expirée' : ''}`} style={{ fontSize: 9, fontWeight: 800, padding: '1px 5px', borderRadius: 4, color: hab.expiree ? sc.rouge : NIVEAUX[hab.niveau]?.couleur, border: `1px solid ${hab.expiree ? sc.rouge : NIVEAUX[hab.niveau]?.couleur}55` }}>{NIVEAUX[hab.niveau]?.court}</span>
          : <span title="Non habilité" style={{ fontSize: 10, color: sc.rouge }}>⚠</span>)}
        {p.equipe && <span title={`${p.equipe.libelle} ${p.equipe.horaire}`} style={{ width: 8, height: 8, borderRadius: 2, background: p.equipe.couleur, alignSelf: 'center' }} />}
      </span>
    </div>
  );
};

const EnCours = ({ o }: { o: any }) => (
  <div style={{ fontSize: 11, color: sc.vert, background: 'rgba(52,211,153,0.07)', border: '1px solid rgba(52,211,153,0.2)', borderRadius: 6, padding: '4px 7px', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
    <span>▶ {o.ofReference} · op {o.numeroOp} {o.libelle}</span>
    <span style={{ color: o.operateur ? sc.text : sc.orange }}>{o.operateur ? `👷 ${o.operateur}` : 'opérateur non déclaré'}</span>
    <span style={{ color: sc.muted2 }}>depuis {fHeure(o.depuis)}</span>
  </div>
);

const ETAT_MACHINE: Record<string, string> = {
  MARCHE: sc.vert, EN_MARCHE: sc.vert, ARRET: sc.rouge, PANNE: sc.rouge, EN_PANNE: sc.rouge, ATTENTE: sc.jaune,
  REGLAGE: sc.jaune, MAINTENANCE: sc.orange, EN_SERVICE: sc.vert, DISPONIBLE: sc.blue, HORS_SERVICE: sc.muted,
};

export function OrganisationTab({ onFiche }: { onFiche: (id: string) => void }) {
  const { ref, recharger } = useReferentiels();
  const [date, setDate] = useState(auj());
  const [siteId, setSiteId] = useState('');
  const [equipeId, setEquipeId] = useState('');
  const [data, setData] = useState<any>(null);
  const [modal, setModal] = useState<any>(null);
  const [voirInfos, setVoirInfos] = useState(false);

  const charger = useCallback(() => {
    api.get('/rh/organisation', { params: { date, siteId: siteId || undefined, equipeId: equipeId || undefined } })
      .then((r) => setData(r.data)).catch((e) => alert(msgErreur(e)));
  }, [date, siteId, equipeId]);
  useEffect(() => { charger(); }, [charger]);
  useEffect(() => {
    if (!data?.estAujourdhui) return;
    const t = setInterval(charger, 60000);
    return () => clearInterval(t);
  }, [data?.estAujourdhui, charger]);

  const affecter = (type: string, ressourceId: string) => setModal({ type, ressourceId, dateDebut: date });
  const lesPersonnes = (liste: any[]) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {liste.map((p) => <Personne key={p.affectationId} p={p} onClick={() => onFiche(p.employeId)} />)}
    </div>
  );
  const plus = (type: string, id: string) => (
    <button onClick={() => affecter(type, id)} title="Affecter une personne" style={{ background: 'none', border: `1px dashed ${sc.border}`, color: sc.muted2, borderRadius: 6, fontSize: 11, padding: '3px 8px', cursor: 'pointer', fontFamily: 'inherit' }}>+ affecter</button>
  );

  const alertes = (data?.alertes || []).filter((a: any) => voirInfos || a.niveau !== 'INFO');
  const nbInfos = (data?.alertes || []).filter((a: any) => a.niveau === 'INFO').length;
  const st = data?.stats || {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn petit onClick={() => setDate(decaler(date, -1))}>◀</Btn>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value || auj())} style={champ} />
        <Btn petit onClick={() => setDate(decaler(date, 1))}>▶</Btn>
        {date !== auj() && <Btn petit onClick={() => setDate(auj())}>Aujourd'hui</Btn>}
        <select value={siteId} onChange={(e) => setSiteId(e.target.value)} style={champ}>
          <option value="">Tous les sites</option>
          {(ref?.sites || []).map((s: any) => <option key={s.id} value={s.id}>{s.code} — {s.nom}</option>)}
        </select>
        <select value={equipeId} onChange={(e) => setEquipeId(e.target.value)} style={champ}>
          <option value="">Toutes les équipes</option>
          {(ref?.equipes || []).map((q: any) => <option key={q.id} value={q.id}>{q.libelle} ({q.heureDebut}–{q.heureFin})</option>)}
        </select>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <Btn onClick={charger}>↻</Btn>
          <Btn primaire onClick={() => setModal({ dateDebut: date })}>+ Affecter</Btn>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10 }}>
        {[
          { l: 'Effectif', v: st.effectif, c: sc.blue },
          { l: 'Affectés', v: st.affectes, c: sc.vert },
          { l: 'Sans affectation', v: st.nonAffectes, c: st.nonAffectes ? sc.jaune : sc.muted2 },
          { l: 'Absents', v: st.absents, c: st.absents ? sc.orange : sc.muted2 },
          { l: 'Opérations en cours', v: st.operationsEnCours, c: sc.vert },
          { l: 'Alertes', v: st.alertes, c: st.alertes ? sc.rouge : sc.vert },
        ].map((k) => (
          <Card key={k.l} style={{ padding: 12 }}>
            <div style={{ fontSize: 10, color: sc.muted, textTransform: 'uppercase', fontWeight: 600, letterSpacing: '0.05em' }}>{k.l}</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: k.c, marginTop: 4 }}>{k.v ?? '—'}</div>
          </Card>
        ))}
      </div>

      {data && (alertes.length > 0 || nbInfos > 0) && (
        <Card style={{ padding: 12 }}>
          <Titre droite={nbInfos > 0 && <Btn petit onClick={() => setVoirInfos(!voirInfos)}>{voirInfos ? 'Masquer' : 'Voir'} les {nbInfos} informations</Btn>}>Points d'attention</Titre>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {alertes.map((a: any, i: number) => (
              <div key={i} onClick={() => a.employeId && onFiche(a.employeId)} style={{ display: 'flex', gap: 8, fontSize: 12, color: sc.text, cursor: a.employeId ? 'pointer' : 'default' }}>
                <span style={{ color: a.niveau === 'ERREUR' ? sc.rouge : a.niveau === 'ATTENTION' ? sc.orange : sc.muted2 }}>{a.niveau === 'ERREUR' ? '⛔' : a.niveau === 'ATTENTION' ? '⚠️' : 'ℹ️'}</span>
                {a.message}
              </div>
            ))}
            {!alertes.length && <div style={{ fontSize: 12, color: sc.vert }}>✓ Aucune anomalie</div>}
          </div>
        </Card>
      )}

      {data?.sites.map((s: any) => (
        <div key={s.id} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {data.sites.length > 1 && <div style={{ fontSize: 13, fontWeight: 800, color: sc.blue, marginTop: 4 }}>📍 {s.code} — {s.nom}</div>}
          {s.ateliers.map((a: any) => (
            <Card key={a.id}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14, fontWeight: 800, color: sc.text }}>🏭 {a.nom}</span>
                <Badge label={a.code} color={sc.muted2} />
                {a.responsable && <span style={{ fontSize: 11, color: sc.muted2 }}>Resp. (compte) : {a.responsable}</span>}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto', alignItems: 'center' }}>
                  {a.personnes.map((p: any) => <div key={p.affectationId} style={{ minWidth: 200 }}><Personne p={p} onClick={() => onFiche(p.employeId)} /></div>)}
                  {plus('ATELIER', a.id)}
                </div>
              </div>
              {!a.postes.length && <div style={{ fontSize: 12, color: sc.muted }}>Aucun poste de charge dans cet atelier.</div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 10 }}>
                {a.postes.map((p: any) => <PosteCarte key={p.id} p={p} lesPersonnes={lesPersonnes} plus={plus} />)}
              </div>
            </Card>
          ))}
          {s.postesSansAtelier.length > 0 && (
            <Card>
              <Titre>Postes sans atelier</Titre>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 10 }}>
                {s.postesSansAtelier.map((p: any) => <PosteCarte key={p.id} p={p} lesPersonnes={lesPersonnes} plus={plus} />)}
              </div>
            </Card>
          )}
          {s.magasins.length > 0 && (
            <Card>
              <Titre>📦 Magasins</Titre>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 10 }}>
                {s.magasins.map((m: any) => (
                  <div key={m.id} style={{ background: sc.card2, border: `1px solid ${sc.border}`, borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: sc.text }}>{m.code}</span>
                      <Badge label={m.type} color={sc.muted2} />
                      <span style={{ marginLeft: 'auto' }}>{plus('MAGASIN', m.id)}</span>
                    </div>
                    <div style={{ fontSize: 11, color: sc.muted2 }}>{m.nom}{m.responsable ? ` · resp. ${m.responsable}` : ''}</div>
                    {m.personnes.length ? lesPersonnes(m.personnes) : <div style={{ fontSize: 11, color: sc.muted }}>Personne d'affecté</div>}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      ))}

      {data && (
        <Card>
          <Titre droite={<Badge label={`${data.nonAffectes.length}`} color={sc.jaune} />}>Sans affectation ce jour</Titre>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {data.nonAffectes.map((e: any) => (
              <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 8, background: sc.card2, border: `1px solid ${sc.border}` }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: (JOUR[e.jour?.statut] || JOUR.PREVU).couleur }} />
                <span onClick={() => onFiche(e.id)} style={{ fontSize: 12, fontWeight: 600, color: sc.text, cursor: 'pointer' }}>{e.prenom} {e.nom}</span>
                <span style={{ fontSize: 10, color: sc.muted2 }}>{e.fonction}</span>
                <Btn petit onClick={() => setModal({ employeId: e.id, dateDebut: date })}>Affecter</Btn>
              </div>
            ))}
            {!data.nonAffectes.length && <span style={{ fontSize: 12, color: sc.vert }}>Tout le monde est affecté.</span>}
          </div>
          <div style={{ display: 'flex', gap: 14, marginTop: 12, fontSize: 10, color: sc.muted2, flexWrap: 'wrap' }}>
            {Object.values(JOUR).map((j) => <span key={j.label}><span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: j.couleur, marginRight: 4 }} />{j.label}</span>)}
            <span>★ principale</span>
            {Object.values(NIVEAUX).map((n) => <span key={n.court} style={{ color: n.couleur }}>{n.court} = {n.label}</span>)}
          </div>
        </Card>
      )}

      {modal && <AffectationModal refs={ref} initial={modal} onClose={() => setModal(null)} onOk={() => { setModal(null); charger(); recharger(); }} />}
    </div>
  );
}

function PosteCarte({ p, lesPersonnes, plus }: { p: any; lesPersonnes: (l: any[]) => ReactNode; plus: (t: string, id: string) => ReactNode }) {
  const vide = !p.personnes.length && p.machines.every((m: any) => !m.personnes.length);
  return (
    <div style={{ background: sc.card2, border: `1px solid ${vide ? 'rgba(252,211,77,0.25)' : sc.border}`, borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: sc.text }}>🛠️ {p.code}</span>
        <span style={{ fontSize: 11, color: sc.muted2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.libelle}</span>
        <span style={{ marginLeft: 'auto' }}>{plus('POSTE', p.id)}</span>
      </div>
      {p.personnes.length > 0 && lesPersonnes(p.personnes)}
      {p.enCours.map((o: any) => <EnCours key={o.id} o={o} />)}
      {p.machines.map((m: any) => (
        <div key={m.id} style={{ borderLeft: `2px solid ${ETAT_MACHINE[m.etatTempsReel] || ETAT_MACHINE[m.etat] || sc.muted}`, paddingLeft: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: sc.text }}>⚙️ {m.code}</span>
            <span style={{ fontSize: 10, color: sc.muted2 }}>{m.etatTempsReel || m.etat}{m.enLigne === false ? ' · hors ligne' : ''}</span>
            <span style={{ marginLeft: 'auto' }}>{plus('MACHINE', m.id)}</span>
          </div>
          {m.personnes.length ? lesPersonnes(m.personnes) : <div style={{ fontSize: 11, color: sc.muted }}>Personne d'affecté</div>}
          {m.enCours.map((o: any) => <EnCours key={o.id} o={o} />)}
        </div>
      ))}
      {vide && !p.machines.length && <div style={{ fontSize: 11, color: sc.jaune }}>Personne d'affecté</div>}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Habilitations — matrice employés × postes / machines / magasins
// ═══════════════════════════════════════════════════════════════════════════
export function HabilitationsTab({ onFiche }: { onFiche: (id: string) => void }) {
  const { ref, recharger } = useReferentiels();
  const [siteId, setSiteId] = useState('');
  const [m, setM] = useState<any>(null);
  const [filtre, setFiltre] = useState('');
  const [types, setTypes] = useState<Record<string, boolean>>({ POSTE: true, MACHINE: true, MAGASIN: true });
  const [modal, setModal] = useState<any>(null);

  const charger = useCallback(() => {
    api.get('/rh/habilitations/matrice', { params: { siteId: siteId || undefined } }).then((r) => setM(r.data)).catch((e) => alert(msgErreur(e)));
  }, [siteId]);
  useEffect(() => { charger(); }, [charger]);

  const ressources = (m?.ressources || []).filter((r: any) => types[r.type]);
  const employes = (m?.employes || []).filter((e: any) => !filtre || `${e.nom} ${e.prenom} ${e.matricule} ${e.poste}`.toLowerCase().includes(filtre.toLowerCase()));
  const nbHab = (e: any) => Object.keys(m?.cellules?.[e.id] || {}).length;

  const cellule = (e: any, r: any) => {
    const c = m?.cellules?.[e.id]?.[r.id];
    const ouvrir = () => setModal(c
      ? { id: c.id, employeId: e.id, prenom: e.prenom, nom: e.nom, ressourceCode: r.code, niveau: c.niveau, dateExpiration: c.dateExpiration }
      : { employeId: e.id, type: r.type, ressourceId: r.id });
    if (!c) return <td key={r.id} onClick={ouvrir} style={{ ...tdM, cursor: 'pointer', color: 'rgba(79,195,247,0.12)' }} title={`Habiliter ${e.prenom} sur ${r.code}`}>·</td>;
    const n = NIVEAUX[c.niveau];
    const coul = c.expiree ? sc.rouge : n?.couleur;
    return (
      <td key={r.id} onClick={ouvrir} style={{ ...tdM, cursor: 'pointer' }} title={`${n?.label}${c.dateExpiration ? ` — expire le ${fDate(c.dateExpiration)}` : ''}${c.expiree ? ' (EXPIRÉE)' : ''}`}>
        <span style={{
          display: 'inline-block', minWidth: 26, padding: '3px 4px', borderRadius: 5, fontSize: 10, fontWeight: 800,
          background: `${coul}22`, color: coul, border: `1px solid ${c.expireBientot ? sc.orange : c.expiree ? sc.rouge : 'transparent'}`,
          textDecoration: c.expiree ? 'line-through' : 'none',
        }}>{n?.court}</span>
      </td>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input placeholder="🔍 Personne…" value={filtre} onChange={(e) => setFiltre(e.target.value)} style={{ ...champ, width: 200 }} />
        <select value={siteId} onChange={(e) => setSiteId(e.target.value)} style={champ}>
          <option value="">Tous les sites</option>
          {(ref?.sites || []).map((s: any) => <option key={s.id} value={s.id}>{s.code}</option>)}
        </select>
        {Object.keys(types).map((t) => (
          <label key={t} style={{ fontSize: 12, color: sc.muted2, display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={types[t]} onChange={(e) => setTypes({ ...types, [t]: e.target.checked })} /> {TYPES_RESSOURCE[t].label}s
          </label>
        ))}
        <div style={{ marginLeft: 'auto' }}><Btn primaire onClick={() => setModal({})}>+ Habilitation</Btn></div>
      </div>

      <Card style={{ padding: 0, overflow: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
          <thead>
            <tr>
              <th style={{ ...thM, textAlign: 'left', position: 'sticky', left: 0, background: sc.card, zIndex: 2, minWidth: 200 }}>Personne</th>
              {ressources.map((r: any) => (
                <th key={r.id} style={{ ...thM, minWidth: 54 }} title={`${r.libelle}${r.parent ? ' — poste ' + r.parent : ''}`}>
                  <div style={{ fontSize: 13 }}>{TYPES_RESSOURCE[r.type].icone}</div>
                  <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', margin: '4px auto 0', maxHeight: 110, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.code}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {employes.map((e: any) => (
              <tr key={e.id}>
                <td style={{ ...tdM, textAlign: 'left', position: 'sticky', left: 0, background: sc.card, zIndex: 1 }}>
                  <span onClick={() => onFiche(e.id)} style={{ fontWeight: 600, color: sc.text, cursor: 'pointer' }}>{e.prenom} {e.nom}</span>
                  <div style={{ fontSize: 10, color: sc.muted }}>{e.matricule} · {e.poste} · {nbHab(e)} hab.</div>
                </td>
                {ressources.map((r: any) => cellule(e, r))}
              </tr>
            ))}
            <tr>
              <td style={{ ...tdM, textAlign: 'left', position: 'sticky', left: 0, background: sc.card, fontSize: 10, color: sc.muted2, fontWeight: 700, textTransform: 'uppercase' }}>Personnes habilitées</td>
              {ressources.map((r: any) => {
                const n = m?.couverture?.[r.id] || 0;
                return <td key={r.id} style={{ ...tdM, fontWeight: 800, color: n === 0 ? sc.rouge : n === 1 ? sc.orange : sc.vert }} title={n === 0 ? 'Personne' : n === 1 ? 'Pas de remplaçant' : ''}>{n}</td>;
              })}
            </tr>
          </tbody>
        </table>
      </Card>
      <div style={{ display: 'flex', gap: 14, fontSize: 11, color: sc.muted2, flexWrap: 'wrap' }}>
        {Object.values(NIVEAUX).map((n) => <span key={n.court}><b style={{ color: n.couleur }}>{n.court}</b> {n.label}</span>)}
        <span><span style={{ border: `1px solid ${sc.orange}`, padding: '0 4px', borderRadius: 3 }}>cadre orange</span> expire sous 30 j</span>
        <span style={{ color: sc.rouge }}>barré rouge : expirée</span>
        <span>Une habilitation sur un poste vaut pour toutes ses machines. Cliquez une case pour habiliter ou modifier.</span>
      </div>

      {modal && <HabilitationModal refs={ref} initial={modal} onClose={() => setModal(null)} onOk={() => { setModal(null); charger(); recharger(); }} />}
    </div>
  );
}
const thM: CSSProperties = { padding: '8px 6px', color: sc.muted, fontSize: 10, fontWeight: 700, textAlign: 'center', borderBottom: `1px solid ${sc.border}`, verticalAlign: 'bottom' };
const tdM: CSSProperties = { padding: '6px', textAlign: 'center', borderBottom: '1px solid rgba(79,195,247,0.05)', borderRight: '1px solid rgba(79,195,247,0.03)' };

// ═══════════════════════════════════════════════════════════════════════════
// 3. Affectations — liste
// ═══════════════════════════════════════════════════════════════════════════
const th: CSSProperties = { padding: '8px 10px', textAlign: 'left', color: sc.muted, fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', borderBottom: `1px solid ${sc.border}`, whiteSpace: 'nowrap' };
const td: CSSProperties = { padding: '8px 10px', borderBottom: '1px solid rgba(79,195,247,0.05)', color: sc.muted2, fontSize: 12 };

export function AffectationsTab({ onFiche }: { onFiche: (id: string) => void }) {
  const { ref, recharger } = useReferentiels();
  const [mode, setMode] = useState<'date' | 'toutes'>('date');
  const [date, setDate] = useState(auj());
  const [employeId, setEmployeId] = useState('');
  const [liste, setListe] = useState<any[]>([]);
  const [modal, setModal] = useState<any>(null);

  const charger = useCallback(() => {
    api.get('/rh/affectations', { params: { date: mode === 'date' ? date : undefined, toutes: mode === 'toutes' ? 'true' : undefined, employeId: employeId || undefined } })
      .then((r) => setListe(r.data)).catch((e) => alert(msgErreur(e)));
  }, [mode, date, employeId]);
  useEffect(() => { charger(); }, [charger]);

  const terminer = async (a: any) => {
    const fin = window.prompt(`Fin de l'affectation de ${a.prenom} ${a.nom} sur ${a.ressourceCode} (AAAA-MM-JJ)`, auj());
    if (!fin) return;
    try { await api.put(`/rh/affectations/${a.id}/terminer`, { dateFin: fin }); charger(); } catch (e) { alert(msgErreur(e)); }
  };
  const supprimer = async (a: any) => {
    if (!window.confirm(`Supprimer l'affectation de ${a.prenom} ${a.nom} sur ${a.ressourceCode} ? (préférez « Terminer » pour garder l'historique)`)) return;
    try { await api.delete(`/rh/affectations/${a.id}`); charger(); } catch (e) { alert(msgErreur(e)); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <select value={mode} onChange={(e) => setMode(e.target.value as any)} style={champ}>
          <option value="date">En cours le</option>
          <option value="toutes">Toutes (historique)</option>
        </select>
        {mode === 'date' && <input type="date" value={date} onChange={(e) => setDate(e.target.value || auj())} style={champ} />}
        <select value={employeId} onChange={(e) => setEmployeId(e.target.value)} style={champ}>
          <option value="">Toutes les personnes</option>
          {(ref?.employes || []).map((e: any) => <option key={e.id} value={e.id}>{e.nom} {e.prenom}</option>)}
        </select>
        <div style={{ marginLeft: 'auto' }}><Btn primaire onClick={() => setModal({ employeId: employeId || undefined })}>+ Affectation</Btn></div>
      </div>
      <Card style={{ padding: 0, overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Personne', 'Où', 'Rôle', 'Équipe', 'Du', 'Au', '', ''].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {liste.map((a) => (
              <tr key={a.id} style={{ opacity: a.enCours || mode === 'date' ? 1 : 0.6 }}>
                <td style={td}><span onClick={() => onFiche(a.employeId)} style={{ color: sc.text, fontWeight: 600, cursor: 'pointer' }}>{a.prenom} {a.nom}</span><div style={{ fontSize: 10, color: sc.muted }}>{a.matricule} · {a.fonction}</div></td>
                <td style={td}><span style={{ color: sc.text }}>{TYPES_RESSOURCE[a.type]?.icone} {a.ressourceCode}</span><div style={{ fontSize: 10, color: sc.muted }}>{a.ressourceLibelle}</div></td>
                <td style={td}>{ROLES[a.role] || a.role} {a.principale && <span style={{ color: sc.jaune }} title="Principale">★</span>}</td>
                <td style={td}>{a.equipeCode ? <Badge label={a.equipeCode} color={a.equipeCouleur} /> : '—'}</td>
                <td style={td}>{fDate(a.dateDebut)}</td>
                <td style={td}>{a.dateFin ? fDate(a.dateFin) : <span style={{ color: sc.vert }}>en cours</span>}</td>
                <td style={td}>{a.commentaire === '[DEMO]' ? <Badge label="démo" color={sc.muted2} /> : a.commentaire}</td>
                <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                  <span style={{ display: 'inline-flex', gap: 4 }}>
                    <Btn petit onClick={() => setModal({ ...a })}>Modifier</Btn>
                    {!a.dateFin && <Btn petit onClick={() => terminer(a)}>Terminer</Btn>}
                    <Btn petit danger onClick={() => supprimer(a)}>✕</Btn>
                  </span>
                </td>
              </tr>
            ))}
            {!liste.length && <tr><td colSpan={8} style={{ ...td, textAlign: 'center', padding: 30 }}>Aucune affectation</td></tr>}
          </tbody>
        </table>
      </Card>
      {modal && <AffectationModal refs={ref} initial={modal} onClose={() => setModal(null)} onOk={() => { setModal(null); charger(); recharger(); }} />}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. Équipes (horaires) et rattachement des employés
// ═══════════════════════════════════════════════════════════════════════════
export function EquipesTab({ onFiche }: { onFiche: (id: string) => void }) {
  const { ref, recharger } = useReferentiels();
  const [modal, setModal] = useState<any>(null);

  const changerEquipe = async (employeId: string, equipeId: string) => {
    try { await api.put(`/rh/employes/${employeId}/organisation`, { equipeId: equipeId || null }); recharger(); } catch (e) { alert(msgErreur(e)); }
  };
  const supprimer = async (q: any) => {
    if (!window.confirm(`Supprimer l'équipe ${q.libelle} ?`)) return;
    try { await api.delete(`/rh/equipes/${q.id}`); recharger(); } catch (e) { alert(msgErreur(e)); }
  };
  const equipes = ref?.equipes || [];
  const sans = (ref?.employes || []).filter((e: any) => !e.equipeId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Btn primaire onClick={() => setModal({ jours: [1, 2, 3, 4, 5], couleur: '#4FC3F7', actif: true })}>+ Équipe</Btn></div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))', gap: 12 }}>
        {[...equipes, { id: '', libelle: 'Sans équipe', code: '—', couleur: sc.muted, virtuelle: true }].map((q: any) => {
          const membres = q.virtuelle ? sans : (ref?.employes || []).filter((e: any) => e.equipeId === q.id);
          return (
            <Card key={q.id || 'sans'} style={{ borderTop: `3px solid ${q.couleur}`, opacity: q.actif === false ? 0.5 : 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 800, color: sc.text }}>{q.libelle}</span>
                {!q.virtuelle && <Badge label={q.code} color={q.couleur} />}
                {q.actif === false && <Badge label="inactive" color={sc.muted} />}
                {!q.virtuelle && <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                  <Btn petit onClick={() => setModal({ ...q })}>✎</Btn>
                  <Btn petit danger onClick={() => supprimer(q)}>✕</Btn>
                </span>}
              </div>
              {!q.virtuelle && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                  <span style={{ fontSize: 16, fontWeight: 800, color: q.couleur, whiteSpace: 'nowrap' }}>{q.heureDebut} – {q.heureFin}</span>
                  <span style={{ display: 'flex', gap: 2 }}>
                    {JOURS_SEMAINE.map((j, i) => (
                      <span key={i} style={{ width: 16, height: 16, borderRadius: 3, fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', background: q.jours?.map(Number).includes(i + 1) ? `${q.couleur}33` : 'transparent', color: q.jours?.map(Number).includes(i + 1) ? q.couleur : sc.muted }}>{j}</span>
                    ))}
                  </span>
                  {q.siteCode && <Badge label={q.siteCode} color={sc.muted2} />}
                </div>
              )}
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {membres.map((e: any) => (
                  <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span onClick={() => onFiche(e.id)} style={{ fontSize: 12, color: sc.text, cursor: 'pointer', flex: 1 }}>{e.prenom} {e.nom} <span style={{ color: sc.muted, fontSize: 10 }}>{e.poste}</span></span>
                    <select value={e.equipeId || ''} onChange={(ev) => changerEquipe(e.id, ev.target.value)} style={{ ...champ, padding: '2px 4px', fontSize: 10 }}>
                      <option value="">Sans équipe</option>
                      {equipes.map((x: any) => <option key={x.id} value={x.id}>{x.code}</option>)}
                    </select>
                  </div>
                ))}
                {!membres.length && <span style={{ fontSize: 11, color: sc.muted }}>Aucun membre</span>}
              </div>
            </Card>
          );
        })}
      </div>
      {modal && <EquipeModal initial={modal} sites={ref?.sites || []} onClose={() => setModal(null)} onOk={() => { setModal(null); recharger(); }} />}
    </div>
  );
}

function EquipeModal({ initial, sites, onClose, onOk }: { initial: any; sites: any[]; onClose: () => void; onOk: () => void }) {
  const [f, setF] = useState<any>({ code: '', libelle: '', heureDebut: '08:00', heureFin: '16:00', siteId: '', ...initial, jours: (initial.jours || []).map(Number) });
  const maj = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const enregistrer = async () => {
    const corps = { code: f.code, libelle: f.libelle, heureDebut: f.heureDebut, heureFin: f.heureFin, jours: f.jours, couleur: f.couleur, actif: f.actif, siteId: f.siteId || null };
    try {
      if (f.id) await api.put(`/rh/equipes/${f.id}`, corps); else await api.post('/rh/equipes', corps);
      onOk();
    } catch (e) { alert(msgErreur(e)); }
  };
  return (
    <Modal titre={f.id ? `Équipe ${f.libelle}` : 'Nouvelle équipe'} onClose={onClose} largeur={480}
      pied={<><Btn onClick={onClose}>Annuler</Btn><Btn primaire onClick={enregistrer}>Enregistrer</Btn></>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Champ label="Code *"><input style={{ ...champ, width: '100%' }} value={f.code} onChange={(e) => maj('code', e.target.value.toUpperCase())} /></Champ>
        <Champ label="Libellé *"><input style={{ ...champ, width: '100%' }} value={f.libelle} onChange={(e) => maj('libelle', e.target.value)} /></Champ>
        <Champ label="Début"><input type="time" style={{ ...champ, width: '100%' }} value={f.heureDebut} onChange={(e) => maj('heureDebut', e.target.value)} /></Champ>
        <Champ label="Fin"><input type="time" style={{ ...champ, width: '100%' }} value={f.heureFin} onChange={(e) => maj('heureFin', e.target.value)} /></Champ>
        <div style={{ gridColumn: '1 / -1' }}>
          <Label>Jours travaillés</Label>
          <div style={{ display: 'flex', gap: 4 }}>
            {JOURS_SEMAINE.map((j, i) => {
              const on = f.jours.includes(i + 1);
              return <button key={i} onClick={() => maj('jours', on ? f.jours.filter((x: number) => x !== i + 1) : [...f.jours, i + 1].sort())} style={{ width: 34, height: 30, borderRadius: 6, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700, border: `1px solid ${on ? sc.blue : sc.border}`, background: on ? 'rgba(79,195,247,0.15)' : 'transparent', color: on ? sc.blue : sc.muted2 }}>{j}</button>;
            })}
          </div>
        </div>
        <Champ label="Couleur"><input type="color" style={{ ...champ, width: '100%', height: 34, padding: 2 }} value={f.couleur} onChange={(e) => maj('couleur', e.target.value.toUpperCase())} /></Champ>
        <Champ label="Site (vide = tous)">
          <select style={{ ...champ, width: '100%' }} value={f.siteId || ''} onChange={(e) => maj('siteId', e.target.value)}>
            <option value="">Tous</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.code}</option>)}
          </select>
        </Champ>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: sc.text }}><input type="checkbox" checked={f.actif !== false} onChange={(e) => maj('actif', e.target.checked)} /> Active</label>
      </div>
    </Modal>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. Activité — qui a fait quoi (opérations, mouvements de stock, arrêts)
// ═══════════════════════════════════════════════════════════════════════════
const ICONE_EVT: Record<string, string> = { OPERATION: '⚙️', MOUVEMENT: '📦', ARRET: '⏸️' };

export function Evenement({ e }: { e: any }) {
  let quoi: ReactNode = null;
  if (e.type === 'OPERATION') {
    quoi = <>
      <b style={{ color: sc.text }}>{e.ofReference}</b> · op {e.numeroOp} {e.libelle} · {e.article}
      <span style={{ color: sc.muted2 }}> — {e.machine || e.poste}</span>
      {e.statut === 'TERMINEE'
        ? <span style={{ color: sc.vert }}> · {Number(e.qteBonne)} bonnes{Number(e.qteRebut) > 0 && <span style={{ color: sc.rouge }}> / {Number(e.qteRebut)} rebut</span>} · {Number(e.tempsMin).toFixed(0)} min</span>
        : <Badge label={e.statut} color={e.statut === 'EN_COURS' ? sc.vert : sc.jaune} />}
    </>;
  } else if (e.type === 'MOUVEMENT') {
    quoi = <>
      <span style={{ color: e.sens > 0 ? sc.vert : sc.orange, fontWeight: 700 }}>{e.sens > 0 ? '+' : '−'}{Number(e.quantite)}</span> {e.article}
      <span style={{ color: sc.muted2 }}> · {e.typeMouvement}{e.lot ? ` · lot ${e.lot}` : ''}{e.magasin ? ` · ${e.magasin}` : ''}{e.emplacement ? `/${e.emplacement}` : ''}</span>
    </>;
  } else {
    quoi = <>Arrêt {e.machine || e.poste} · {e.motif || 'motif à saisir'}{e.dureeMin ? ` · ${Number(e.dureeMin).toFixed(0)} min` : ''}{e.source === 'AUTO' && <Badge label="auto" color={sc.muted2} />}</>;
  }
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '92px 22px 150px 1fr', gap: 8, alignItems: 'baseline', fontSize: 12, padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.05)', color: sc.muted2 }}>
      <span style={{ fontSize: 11 }}>{fHeure(e.debut)}</span>
      <span>{ICONE_EVT[e.type]}</span>
      <span style={{ color: e.personne ? sc.text : sc.orange, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.personne || 'Non attribué'}</span>
      <span>{quoi}</span>
    </div>
  );
}

export function ActiviteTab({ onFiche }: { onFiche: (id: string) => void }) {
  const { ref } = useReferentiels();
  const [fin, setFin] = useState(auj());
  const [debut, setDebut] = useState(decaler(auj(), -6));
  const [employeId, setEmployeId] = useState('');
  const [ress, setRess] = useState('');           // "MACHINE:id" …
  const [types, setTypes] = useState<Record<string, boolean>>({ OPERATION: true, MOUVEMENT: true, ARRET: true });
  const [data, setData] = useState<any>(null);

  const charger = useCallback(() => {
    const [t, id] = ress ? ress.split(':') : ['', ''];
    api.get('/rh/activite', { params: { debut, fin, employeId: employeId || undefined, ...(t ? { [cleRessource[t]]: id } : {}) } })
      .then((r) => setData(r.data)).catch((e) => alert(msgErreur(e)));
  }, [debut, fin, employeId, ress]);
  useEffect(() => { charger(); }, [charger]);

  const evts = useMemo(() => (data?.evenements || []).filter((e: any) => types[e.type]), [data, types]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} style={champ} />
        <span style={{ color: sc.muted }}>→</span>
        <input type="date" value={fin} onChange={(e) => setFin(e.target.value)} style={champ} />
        <select value={employeId} onChange={(e) => setEmployeId(e.target.value)} style={champ}>
          <option value="">Toutes les personnes</option>
          {(ref?.employes || []).map((e: any) => <option key={e.id} value={e.id}>{e.nom} {e.prenom}</option>)}
        </select>
        <select value={ress} onChange={(e) => setRess(e.target.value)} style={champ}>
          <option value="">Toutes les ressources</option>
          {['MACHINE', 'POSTE', 'MAGASIN'].map((t) => (
            <optgroup key={t} label={`${TYPES_RESSOURCE[t].label}s`}>
              {optionsRessources(ref, t).map((o: any) => <option key={o.id} value={`${t}:${o.id}`}>{o.label}</option>)}
            </optgroup>
          ))}
        </select>
        {Object.keys(types).map((t) => (
          <label key={t} style={{ fontSize: 12, color: sc.muted2, display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={types[t]} onChange={(e) => setTypes({ ...types, [t]: e.target.checked })} /> {ICONE_EVT[t]} {t === 'OPERATION' ? 'Opérations' : t === 'MOUVEMENT' ? 'Stock' : 'Arrêts'}
          </label>
        ))}
      </div>

      <Card style={{ padding: 0, overflow: 'auto' }}>
        <div style={{ padding: '12px 14px 0' }}><Titre>Synthèse par personne</Titre></div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Personne', 'Opérations', 'Heures', 'Pièces bonnes', 'Rebut', 'Mouvements stock', 'Arrêts saisis', 'Où'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {(data?.synthese || []).map((s: any, i: number) => (
              <tr key={i}>
                <td style={td}>{s.employeId
                  ? <span onClick={() => onFiche(s.employeId)} style={{ color: sc.text, fontWeight: 600, cursor: 'pointer' }}>{s.personne}</span>
                  : <span style={{ color: sc.orange }} title="Actions sans fiche employé liée (compte non rattaché ou opérateur non déclaré)">{s.personne}</span>}</td>
                <td style={td}>{s.operations || '—'}</td>
                <td style={td}>{s.heures ? `${s.heures} h` : '—'}</td>
                <td style={{ ...td, color: sc.vert }}>{s.qteBonne || '—'}</td>
                <td style={{ ...td, color: s.qteRebut ? sc.rouge : sc.muted2 }}>{s.qteRebut || '—'}</td>
                <td style={td}>{s.mouvements || '—'}</td>
                <td style={td}>{s.arrets || '—'}</td>
                <td style={td}>{s.ressources.join(', ') || '—'}</td>
              </tr>
            ))}
            {!data?.synthese?.length && <tr><td colSpan={8} style={{ ...td, textAlign: 'center', padding: 24 }}>Aucune activité sur la période</td></tr>}
          </tbody>
        </table>
      </Card>

      <Card>
        <Titre droite={<Badge label={`${evts.length} événements`} />}>Chronologie</Titre>
        {evts.slice(0, 300).map((e: any) => <Evenement key={`${e.type}-${e.id}`} e={e} />)}
        {evts.length > 300 && <div style={{ fontSize: 11, color: sc.muted, marginTop: 8 }}>Affichage limité aux 300 derniers : réduisez la période.</div>}
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. Fiche employé
// ═══════════════════════════════════════════════════════════════════════════
export function FicheEmploye({ id, onClose, onChange }: { id: string; onClose: () => void; onChange?: () => void }) {
  const { ref, recharger } = useReferentiels();
  const [f, setF] = useState<any>(null);
  const [modal, setModal] = useState<{ type: 'aff' | 'hab'; initial: any } | null>(null);
  const charger = useCallback(() => { api.get(`/rh/employes/${id}/fiche`).then((r) => setF(r.data)).catch((e) => { alert(msgErreur(e)); onClose(); }); }, [id, onClose]);
  useEffect(() => { charger(); }, [charger]);
  const apres = () => { setModal(null); charger(); recharger(); onChange?.(); };

  const lier = async (utilisateurId: string) => {
    try { const r = await api.put(`/rh/employes/${id}/compte`, { utilisateurId: utilisateurId || null }); setF(r.data); recharger(); } catch (e) { alert(msgErreur(e)); }
  };
  const orga = async (corps: any) => {
    try { const r = await api.put(`/rh/employes/${id}/organisation`, corps); setF(r.data); recharger(); onChange?.(); } catch (e) { alert(msgErreur(e)); }
  };

  if (!f) return <Modal titre="Fiche employé" onClose={onClose}><div style={{ color: sc.muted }}>Chargement…</div></Modal>;
  const synth = f.activite?.synthese?.find((s: any) => s.employeId === id);

  return (
    <Modal titre={<>👤 {f.prenom} {f.nom} <span style={{ fontSize: 12, color: sc.muted2, fontWeight: 500 }}>· {f.matricule} · {f.fonction}</span></>} onClose={onClose} largeur={900}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
          <Card style={{ padding: 12 }}>
            <Label>Aujourd'hui</Label>
            {f.absenceAujourdhui ? <Badge label={`Absent — ${f.absenceAujourdhui}`} color={sc.rouge} />
              : f.affectationsEnCours.length ? <div style={{ fontSize: 12, color: sc.text }}>{f.affectationsEnCours.map((a: any) => `${TYPES_RESSOURCE[a.type]?.icone} ${a.ressourceCode}`).join('  ')}</div>
                : <span style={{ fontSize: 12, color: sc.jaune }}>Sans affectation</span>}
            <div style={{ fontSize: 11, color: sc.muted2, marginTop: 6 }}>{f.siteNom || 'Site non renseigné'} · {f.service || '—'} · {f.typeContrat}</div>
          </Card>
          <Card style={{ padding: 12 }}>
            <Label>Équipe / horaire</Label>
            <select value={f.equipeId || ''} onChange={(e) => orga({ equipeId: e.target.value || null })} style={{ ...champ, width: '100%' }}>
              <option value="">Sans équipe</option>
              {(ref?.equipes || []).map((q: any) => <option key={q.id} value={q.id}>{q.libelle} ({q.heureDebut}–{q.heureFin})</option>)}
            </select>
            <Label>Atelier de rattachement</Label>
            <select value={f.atelierId || ''} onChange={(e) => orga({ atelierId: e.target.value || null })} style={{ ...champ, width: '100%' }}>
              <option value="">—</option>
              {(ref?.ateliers || []).map((a: any) => <option key={a.id} value={a.id}>{a.code} — {a.nom}</option>)}
            </select>
          </Card>
          <Card style={{ padding: 12 }}>
            <Label>Compte de connexion (traçabilité)</Label>
            <select value={f.utilisateurId || ''} onChange={(e) => lier(e.target.value)} style={{ ...champ, width: '100%' }}>
              <option value="">Aucun compte lié</option>
              {(ref?.utilisateurs || []).filter((u: any) => !u.employeId || u.employeId === id).map((u: any) => <option key={u.id} value={u.id}>{u.email} ({u.role})</option>)}
            </select>
            <div style={{ fontSize: 10, color: sc.muted, marginTop: 6 }}>Les actions faites avec ce compte (mouvements, déclarations, arrêts) sont attribuées à cette personne.</div>
          </Card>
          <Card style={{ padding: 12 }}>
            <Label>7 derniers jours</Label>
            <div style={{ fontSize: 12, color: sc.text, lineHeight: 1.7 }}>
              ⚙️ {synth?.operations || 0} opérations · {synth?.heures || 0} h<br />
              ✅ {synth?.qteBonne || 0} bonnes · <span style={{ color: synth?.qteRebut ? sc.rouge : sc.muted2 }}>{synth?.qteRebut || 0} rebut</span><br />
              📦 {synth?.mouvements || 0} mouvements de stock
            </div>
          </Card>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Card>
            <Titre droite={<Btn petit onClick={() => setModal({ type: 'aff', initial: { employeId: id } })}>+ Affecter</Btn>}>Affectations en cours</Titre>
            {f.affectationsEnCours.map((a: any) => (
              <div key={a.id} onClick={() => setModal({ type: 'aff', initial: { ...a } })} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.05)', cursor: 'pointer', fontSize: 12 }}>
                <span>{TYPES_RESSOURCE[a.type]?.icone}</span>
                <span style={{ color: sc.text, fontWeight: 600 }}>{a.ressourceCode}</span>
                <span style={{ color: sc.muted2 }}>{ROLES[a.role]}</span>
                {a.principale && <span style={{ color: sc.jaune }}>★</span>}
                {a.equipeCode && <Badge label={a.equipeCode} color={a.equipeCouleur} />}
                <span style={{ marginLeft: 'auto', fontSize: 11, color: sc.muted2 }}>depuis {fDate(a.dateDebut)}{a.dateFin ? ` → ${fDate(a.dateFin)}` : ''}</span>
              </div>
            ))}
            {!f.affectationsEnCours.length && <div style={{ fontSize: 12, color: sc.muted }}>Aucune</div>}
            {f.historiqueAffectations.length > 0 && <>
              <div style={{ marginTop: 12 }}><Label>Historique</Label></div>
              {f.historiqueAffectations.map((a: any) => (
                <div key={a.id} style={{ fontSize: 11, color: sc.muted2, padding: '3px 0' }}>
                  {TYPES_RESSOURCE[a.type]?.icone} {a.ressourceCode} · {ROLES[a.role]} · {fDate(a.dateDebut)} → {a.dateFin ? fDate(a.dateFin) : '…'}
                </div>
              ))}
            </>}
          </Card>
          <Card>
            <Titre droite={<Btn petit onClick={() => setModal({ type: 'hab', initial: { employeId: id } })}>+ Habilitation</Btn>}>Habilitations — sait travailler sur</Titre>
            {f.habilitations.map((h: any) => (
              <div key={h.id} onClick={() => setModal({ type: 'hab', initial: { ...h } })} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.05)', cursor: 'pointer', fontSize: 12 }}>
                <span>{TYPES_RESSOURCE[h.type]?.icone}</span>
                <span style={{ color: sc.text, fontWeight: 600 }}>{h.ressourceCode}</span>
                <NiveauBadge niveau={h.niveau} expiree={h.expiree} />
                {h.expireBientot && <Badge label="expire bientôt" color={sc.orange} />}
                <span style={{ marginLeft: 'auto', fontSize: 11, color: sc.muted2 }}>{h.dateExpiration ? `jusqu'au ${fDate(h.dateExpiration)}` : 'permanente'}{h.valideParNom ? ` · validée par ${h.valideParNom}` : ''}</span>
              </div>
            ))}
            {!f.habilitations.length && <div style={{ fontSize: 12, color: sc.muted }}>Aucune habilitation</div>}
          </Card>
        </div>

        <Card>
          <Titre droite={<Badge label={`${(f.planifie || []).length}`} color={sc.violet} />}>Travail confié (OF à faire)</Titre>
          {(f.planifie || []).map((t: any, i: number) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: '92px 1fr 140px 110px', gap: 8, alignItems: 'center', fontSize: 12, padding: '6px 0', borderBottom: '1px solid rgba(79,195,247,0.05)', color: sc.muted2 }}>
              <span style={{ fontSize: 11 }}>{t.debutPrevu ? fDate(String(t.debutPrevu).slice(0, 10)) : 'non planifié'}</span>
              <span>
                <b style={{ color: sc.text }}>{t.ofReference}</b>{t.numeroOp ? ` · op ${t.numeroOp}` : ''} {t.libelle}
                <span style={{ color: sc.muted2 }}> — {t.article}</span>
                {t.couleur && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 6 }}><span style={{ width: 10, height: 10, borderRadius: '50%', background: t.hex, border: '1px solid rgba(255,255,255,0.3)' }} />{t.couleur}</span>}
              </span>
              <span>{t.ressource ? `⚙️ ${t.ressource}` : ''}</span>
              <span>{t.type === 'RESPONSABLE' ? <Badge label="Responsable" color={sc.violet} /> : <Badge label={t.statut === 'EN_COURS' ? 'En cours' : 'À faire'} color={t.statut === 'EN_COURS' ? sc.vert : sc.jaune} />}</span>
            </div>
          ))}
          {!(f.planifie || []).length && <div style={{ fontSize: 12, color: sc.muted }}>Aucun ordre de travail confié (Production › Ordres de fabrication › onglet Personnel).</div>}
        </Card>

        <Card>
          <Titre droite={<span style={{ fontSize: 11, color: sc.muted2 }}>{fDate(f.activite?.debut)} → {fDate(f.activite?.fin)}</span>}>Ce qu'il/elle a fait</Titre>
          {(f.activite?.evenements || []).slice(0, 25).map((e: any) => <Evenement key={`${e.type}-${e.id}`} e={e} />)}
          {!f.activite?.evenements?.length && <div style={{ fontSize: 12, color: sc.muted }}>Aucune activité enregistrée sur 7 jours{!f.utilisateurId ? ' (aucun compte lié : seules les opérations d\'OF où la personne est déclarée opérateur apparaissent)' : ''}.</div>}
        </Card>
      </div>
      {modal?.type === 'aff' && <AffectationModal refs={ref} initial={modal.initial} onClose={() => setModal(null)} onOk={apres} />}
      {modal?.type === 'hab' && <HabilitationModal refs={ref} initial={modal.initial} onClose={() => setModal(null)} onOk={apres} />}
    </Modal>
  );
}
