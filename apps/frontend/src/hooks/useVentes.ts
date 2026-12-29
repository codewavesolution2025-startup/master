import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

// ── Ventes : devis, commandes, livraisons, factures, tarifs ─────────────────

const CLES = ['devis', 'devis-detail', 'commandes-clients', 'commande-client', 'a-livrer', 'bons-livraison', 'bon-livraison',
  'factures', 'facture', 'a-facturer', 'ventes-tableau', 'tarifs', 'stock-actuel'];
const invalider = (qc: ReturnType<typeof useQueryClient>) => CLES.forEach(k => qc.invalidateQueries({ queryKey: [k] }));

const params = (f: Record<string, any>) => {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v !== undefined && v !== '' && v !== null && p.set(k, String(v)));
  const s = p.toString();
  return s ? `?${s}` : '';
};

/** Mutation générique qui rafraîchit toutes les vues ventes */
export const useActionVente = <T = any>(fn: (v: T) => Promise<any>) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: T) => fn(v), onSuccess: () => invalider(qc) });
};

export const messageErreur = (e: any) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

// Tableau
export const useTableauVentes = () =>
  useQuery({ queryKey: ['ventes-tableau'], queryFn: () => api.get('/ventes/tableau').then(r => r.data) });

// Prix proposé
export const prixPropose = (articleId: string, clientId?: string, quantite?: number) =>
  api.get(`/ventes/prix${params({ articleId, clientId, quantite })}`).then(r => r.data);

// Paramètres société
export const useParametresSociete = () =>
  useQuery({ queryKey: ['parametres-societe'], queryFn: () => api.get('/ventes/parametres').then(r => r.data), staleTime: 60_000 });
export const useModifierParametres = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.put('/ventes/parametres', data).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['parametres-societe'] }),
  });
};

// Devis
export const useDevisListe = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['devis', f], queryFn: () => api.get(`/devis${params(f)}`).then(r => r.data) });
export const useDevis = (id?: string | null) =>
  useQuery({ queryKey: ['devis-detail', id], queryFn: () => api.get(`/devis/${id}`).then(r => r.data), enabled: !!id });

// Commandes
export const useCommandes = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['commandes-clients', f], queryFn: () => api.get(`/commandes-clients${params(f)}`).then(r => r.data) });
export const useCommande = (id?: string | null) =>
  useQuery({ queryKey: ['commande-client', id], queryFn: () => api.get(`/commandes-clients/${id}`).then(r => r.data), enabled: !!id });
export const useALivrer = (id?: string | null, siteId?: string) =>
  useQuery({
    queryKey: ['a-livrer', id, siteId],
    queryFn: () => api.get(`/commandes-clients/${id}/a-livrer${params({ siteId })}`).then(r => r.data),
    enabled: !!id,
  });

// Livraisons
export const useLivraisons = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['bons-livraison', f], queryFn: () => api.get(`/bons-livraison${params(f)}`).then(r => r.data) });
export const useLivraison = (id?: string | null) =>
  useQuery({ queryKey: ['bon-livraison', id], queryFn: () => api.get(`/bons-livraison/${id}`).then(r => r.data), enabled: !!id });

// Factures
export const useFactures = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['factures', f], queryFn: () => api.get(`/factures${params(f)}`).then(r => r.data) });
export const useFacture = (id?: string | null) =>
  useQuery({ queryKey: ['facture', id], queryFn: () => api.get(`/factures/${id}`).then(r => r.data), enabled: !!id });
export const useAFacturer = (clientId?: string) =>
  useQuery({ queryKey: ['a-facturer', clientId], queryFn: () => api.get(`/factures/a-facturer${params({ clientId })}`).then(r => r.data) });

// Tarifs
export const useTarifs = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['tarifs', f], queryFn: () => api.get(`/ventes/tarifs${params(f)}`).then(r => r.data) });

export { api };
