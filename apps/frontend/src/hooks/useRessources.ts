import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

// ── Ressources industrielles : ateliers, types de machine, machines ─────────

const invalider = (qc: ReturnType<typeof useQueryClient>) => {
  qc.invalidateQueries({ queryKey: ['ateliers'] });
  qc.invalidateQueries({ queryKey: ['machines'] });
  qc.invalidateQueries({ queryKey: ['ressources-synthese'] });
  qc.invalidateQueries({ queryKey: ['postes-charge'] });
};

export const useSyntheseRessources = () =>
  useQuery({
    queryKey: ['ressources-synthese'],
    queryFn: () => api.get('/ressources/synthese').then(r => r.data),
  });

export const useAteliers = (siteId?: string) =>
  useQuery({
    queryKey: ['ateliers', siteId],
    queryFn: () => api.get(`/ateliers${siteId ? `?siteId=${siteId}` : ''}`).then(r => r.data),
  });

export const useCreateAtelier = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/ateliers', data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useRattacherPoste = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ atelierId, posteChargeId }: { atelierId: string; posteChargeId: string }) =>
      api.post(`/ateliers/${atelierId}/postes`, { posteChargeId }).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useTypesMachine = () =>
  useQuery({
    queryKey: ['types-machine'],
    queryFn: () => api.get('/types-machine').then(r => r.data),
  });

export const useCreateTypeMachine = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/types-machine', data).then(r => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['types-machine'] }),
  });
};

export const useMachines = (filters: Record<string, any> = {}) => {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([k, v]) => v && params.set(k, String(v)));
  return useQuery({
    queryKey: ['machines', filters],
    queryFn: () => api.get(`/machines?${params}`).then(r => r.data),
  });
};

export const useCreateMachine = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/machines', data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useChangerEtatMachine = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, etat }: { id: string; etat: string }) =>
      api.put(`/machines/${id}/etat`, { etat }).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};
