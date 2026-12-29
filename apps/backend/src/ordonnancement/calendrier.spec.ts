import { plagesPoste } from './calendrier';

describe('calendrier du poste', () => {
  it('respecte les plages de nuit et retire les fermetures', () => {
    const debut = new Date(2026, 0, 6, 0, 0).getTime(); // mardi
    const fin = new Date(2026, 0, 6, 8, 0).getTime();
    const fermeture = { debut: new Date(2026, 0, 6, 2).getTime(), fin: new Date(2026, 0, 6, 3).getTime() };
    expect(plagesPoste([{ jour: 1, debut: '22:00:00', fin: '06:00:00' }], [fermeture], debut, fin)).toEqual([
      { debut, fin: fermeture.debut }, { debut: fermeture.fin, fin: new Date(2026, 0, 6, 6).getTime() },
    ]);
  });
  it('conserve les fermetures en l’absence de calendrier', () => {
    expect(plagesPoste([], [{ debut: 20, fin: 40 }], 0, 100)).toEqual([{ debut: 0, fin: 20 }, { debut: 40, fin: 100 }]);
  });
});
