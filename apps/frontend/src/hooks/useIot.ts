import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../services/api';

// ── Connexion des machines / automates ──────────────────────────────────────

const invalider = (qc: ReturnType<typeof useQueryClient>) => {
  ['iot-supervision', 'iot-simulateur', 'iot-evenements', 'arrets', 'machines', 'trs-reel'].forEach(k =>
    qc.invalidateQueries({ queryKey: [k] }));
};

/** Vue temps réel, rafraîchie toutes les 5 s */
export const useSupervision = () =>
  useQuery({
    queryKey: ['iot-supervision'],
    queryFn: () => api.get('/iot/supervision').then(r => r.data),
    refetchInterval: 5_000,
  });

export const useInsightsProduction = (scenario?: string, machineId?: string) =>
  useQuery({
    queryKey: ['production-insights', scenario || 'atelier', machineId || ''],
    queryFn: () => api.get('/ai/production-insights' + (scenario ? '/scenario' : ''),
      { params: scenario ? { type: scenario, machineId } : undefined }).then(r => r.data),
    enabled: !scenario || !!machineId,
    refetchInterval: scenario ? false : 30_000,
  });

export const useEvenementsMachine = (machineId?: string) =>
  useQuery({
    queryKey: ['iot-evenements', machineId],
    queryFn: () => api.get(`/iot/machines/${machineId}/evenements?limite=100`).then(r => r.data),
    enabled: !!machineId,
    refetchInterval: 5_000,
  });

export const useSimulateur = () =>
  useQuery({
    queryKey: ['iot-simulateur'],
    queryFn: () => api.get('/iot/simulateur').then(r => r.data),
  });

export const usePiloterSimulateur = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (actif: boolean) => api.put('/iot/simulateur', { actif }).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useCreerConnexion = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: any) => api.post('/iot/connexions', data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useModifierConnexion = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.put(`/iot/connexions/${id}`, data).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};

export const useRegenererJeton = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post(`/iot/connexions/${id}/jeton`).then(r => r.data),
    onSuccess: () => invalider(qc),
  });
};
