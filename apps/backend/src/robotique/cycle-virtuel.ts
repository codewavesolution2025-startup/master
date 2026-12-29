import { StatutCycleVirtuel } from '../database/entities/cycle-robot-virtuel.entity';

export const ETAPES_ROBOT = [
  { code: 'PRISE', libelle: 'Prise virtuelle', part: 0.2 },
  { code: 'TRANSFERT', libelle: 'Transfert virtuel', part: 0.35 },
  { code: 'DEPOSE', libelle: 'Dépose virtuelle', part: 0.35 },
  { code: 'RETOUR', libelle: 'Retour virtuel', part: 0.1 },
];
export type ActionCycle = 'VALIDER' | 'DEMARRER' | 'ETAPE_SUIVANTE' | 'INTERROMPRE';
export interface ProgressionCycle { statut: StatutCycleVirtuel; etapeIndex: number; piecesTerminees: number; quantite: number }

export function avancerCycle(c: ProgressionCycle, action: ActionCycle): ProgressionCycle {
  if (action === 'VALIDER' && c.statut === 'BROUILLON') return { ...c, statut: 'VALIDE' };
  if (action === 'DEMARRER' && c.statut === 'VALIDE') return { ...c, statut: 'EN_COURS' };
  if (action === 'INTERROMPRE' && ['BROUILLON', 'VALIDE', 'EN_COURS'].includes(c.statut)) return { ...c, statut: 'INTERROMPU' };
  if (action === 'ETAPE_SUIVANTE' && c.statut === 'EN_COURS') {
    if (c.etapeIndex < ETAPES_ROBOT.length - 1) return { ...c, etapeIndex: c.etapeIndex + 1 };
    const piecesTerminees = c.piecesTerminees + 1;
    return { ...c, etapeIndex: 0, piecesTerminees, statut: piecesTerminees >= c.quantite ? 'TERMINE' : 'EN_COURS' };
  }
  throw new Error('Transition de cycle invalide');
}
