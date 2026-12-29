import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

// ── Magasins, sous-magasins, emplacements, transferts ───────────────────────

const invalider = (qc: ReturnType<typeof useQueryClient>) => {
  ['magasins', 'magasin', 'stock-magasin', 'stock-non-affecte', 'transferts', 'stock-actuel'].forEach(k =>
    qc.invalidateQueries({ queryKey: [k] }));
};

export const useMagasins = (siteId?: string) =>
  useQuery({
    queryKey: ['magasins', siteId],
    queryFn: () => api.get(`/magasins${siteId ? `?siteId=${siteId}` : ''}`).then(r => r.data),
  });

export const useMagasin = (id?: string) =>
  useQuery({
    queryKey: ['magasin', id],
    queryFn: () => api.get(`/magasins/${id}`).then(r => r.data),
    enabled: !!id,
  });

export const useStockMagasin = (id?: string) =>
  useQuery({
    queryKey: ['stock-magasin', id],
    queryFn: () => api.get(`/magasins/${id}/stock`).then(r => r.data),
    enabled: !!id,
  });

export const useStockNonAffecte = (siteId?: string) =>
  useQuery({
    queryKey: ['stock-non-affecte', siteId],
    queryFn: () => api.get(`/stock/non-affecte${siteId ? `?siteId=${siteId}` : ''}`).then(r => r.data),
  });

export const useTransferts = (siteId?: string) =>
  useQuery({
    queryKey: ['transferts', siteId],
    queryFn: () => api.get(`/transferts${siteId ? `?siteId=${siteId}` : ''}`).then(r => r.data),
  });

export const useCreateMagasin = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/magasins', data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useUpdateMagasin = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.put(`/magasins/${id}`, data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useCreateEmplacementMagasin = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ magasinId, data }: { magasinId: string; data: any }) =>
      api.post(`/magasins/${magasinId}/emplacements`, data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useTransferer = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/transferts', data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};
