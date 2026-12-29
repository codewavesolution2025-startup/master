import { avancerCycle } from './cycle-virtuel';

const brouillon = { statut: 'BROUILLON' as const, etapeIndex: 0, piecesTerminees: 0, quantite: 2 };

describe('cycle robot virtuel', () => {
  it('exige validation et démarrage avant les étapes', () => {
    expect(() => avancerCycle(brouillon, 'DEMARRER')).toThrow();
    expect(() => avancerCycle(brouillon, 'ETAPE_SUIVANTE')).toThrow();
    expect(avancerCycle(avancerCycle(brouillon, 'VALIDER'), 'DEMARRER').statut).toBe('EN_COURS');
  });
  it('termine exactement le nombre de pièces prévu', () => {
    let c = avancerCycle(avancerCycle(brouillon, 'VALIDER'), 'DEMARRER');
    for (let i = 0; i < 8; i++) c = avancerCycle(c, 'ETAPE_SUIVANTE');
    expect(c).toMatchObject({ statut: 'TERMINE', piecesTerminees: 2, etapeIndex: 0 });
    expect(() => avancerCycle(c, 'ETAPE_SUIVANTE')).toThrow();
  });
  it('permet une interruption et bloque la reprise', () => {
    const c = avancerCycle(brouillon, 'INTERROMPRE');
    expect(c.statut).toBe('INTERROMPU');
    expect(() => avancerCycle(c, 'VALIDER')).toThrow();
  });
});
