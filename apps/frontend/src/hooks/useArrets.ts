import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

// ── Arrêts de production et TRS réel ────────────────────────────────────────

const invalider = (qc: ReturnType<typeof useQueryClient>) => {
  qc.invalidateQueries({ queryKey: ['arrets'] });
  qc.invalidateQueries({ queryKey: ['trs-reel'] });
  qc.invalidateQueries({ queryKey: ['machines'] });
  qc.invalidateQueries({ queryKey: ['ressources-synthese'] });
};

export const useArrets = (filters: Record<string, any> = {}) => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => v !== undefined && v !== '' && params.set(k, String(v)));
  return useQuery({
    queryKey: ['arrets', filters],
    queryFn: () => api.get(`/arrets?${params}`).then(r => r.data),
    refetchInterval: 60_000,
  });
};

export const useDeclarerArret = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/arrets', data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useTerminerArret = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data?: any }) => api.put(`/arrets/${id}/terminer`, data || {}).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useTrsReel = (periode = 30) =>
  useQuery({
    queryKey: ['trs-reel', periode],
    queryFn: () => api.get(`/reporting/trs-reel?periode=${periode}`).then(r => r.data),
  });

export const useRequalifierArret = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: { motifId: string; commentaire?: string } }) =>
      api.put(`/arrets/${id}/motif`, data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};
