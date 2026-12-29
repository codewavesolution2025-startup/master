import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

// ── Fabrication « à la Odoo » : nomenclatures, ordres de fabrication ─────────

const CLES = ['mrp-nomenclatures', 'mrp-nomenclature', 'mrp-apercu', 'mrp-par-article', 'mrp-cas-emploi',
  'ordres-fabrication', 'of-composants', 'of-couts', 'of-operations', 'of-personnel', 'teintes', 'gammes', 'stock-actuel'];
const invalider = (qc: ReturnType<typeof useQueryClient>) => CLES.forEach(k => qc.invalidateQueries({ queryKey: [k] }));

const params = (f: Record<string, any>) => {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v !== undefined && v !== '' && v !== null && p.set(k, String(v)));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const messageErreur = (e: any) => {
  const d = e?.response?.data;
  const m = d?.message;
  return Array.isArray(m) ? m.join('\n') : m || 'Erreur';
};

/** Mutation générique : rafraîchit toutes les vues de fabrication */
export const useActionMrp = <T = any>(fn: (v: T) => Promise<any>) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (v: T) => fn(v), onSuccess: () => invalider(qc) });
};

// Nomenclatures
export const useNomenclaturesMrp = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['mrp-nomenclatures', f], queryFn: () => api.get(`/mrp/nomenclatures${params(f)}`).then(r => r.data) });
export const useNomenclatureMrp = (id?: string | null) =>
  useQuery({ queryKey: ['mrp-nomenclature', id], queryFn: () => api.get(`/mrp/nomenclatures/${id}`).then(r => r.data), enabled: !!id });
export const useApercuNomenclature = (id?: string | null, quantite = 1, siteId?: string) =>
  useQuery({
    queryKey: ['mrp-apercu', id, quantite, siteId],
    queryFn: () => api.get(`/mrp/nomenclatures/${id}/apercu${params({ quantite, siteId })}`).then(r => r.data),
    enabled: !!id && quantite > 0,
  });
export const useNomenclaturesArticle = (articleId?: string) =>
  useQuery({ queryKey: ['mrp-par-article', articleId], queryFn: () => api.get(`/mrp/nomenclatures/article/${articleId}`).then(r => r.data), enabled: !!articleId });
export const useCasEmploi = (articleId?: string) =>
  useQuery({ queryKey: ['mrp-cas-emploi', articleId], queryFn: () => api.get(`/mrp/nomenclatures/cas-emploi?articleId=${articleId}`).then(r => r.data), enabled: !!articleId });

// Ordres de fabrication
export const useOfs = (f: Record<string, any> = {}) =>
  useQuery({ queryKey: ['ordres-fabrication', f], queryFn: () => api.get(`/ordres-fabrication${params(f)}`).then(r => r.data) });
export const useOf = (id?: string | null) =>
  useQuery({ queryKey: ['ordres-fabrication', id, 'detail'], queryFn: () => api.get(`/ordres-fabrication/${id}`).then(r => r.data), enabled: !!id });
export const useComposantsOf = (id?: string | null) =>
  useQuery({ queryKey: ['of-composants', id], queryFn: () => api.get(`/ordres-fabrication/${id}/composants`).then(r => r.data), enabled: !!id });
export const useCoutsOf = (id?: string | null) =>
  useQuery({ queryKey: ['of-couts', id], queryFn: () => api.get(`/ordres-fabrication/${id}/couts`).then(r => r.data), enabled: !!id });
export const usePersonnelOf = (id?: string | null) =>
  useQuery({ queryKey: ['of-personnel', id], queryFn: () => api.get(`/ordres-fabrication/${id}/personnel`).then(r => r.data), enabled: !!id });

// Plasturgie : ordre de passage des couleurs par presse
export const useSequenceTeintes = (siteId?: string) =>
  useQuery({ queryKey: ['teintes', siteId], queryFn: () => api.get(`/planification/teintes${params({ siteId })}`).then(r => r.data) });

export { api };
