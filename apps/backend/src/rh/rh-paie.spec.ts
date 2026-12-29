import { BadRequestException, ConflictException } from '@nestjs/common';
import { RhService } from './rh.module';

describe('Calcul des fiches de paie indicatives', () => {
  const dto = { employe_id: 'employe-test', periode_mois: 5, periode_annee: 2026, primes: 100 };
  const employe = { taux_horaire: 20, cout_charges_pct: 45 };

  function service(reponses: any[][]) {
    const query = jest.fn();
    reponses.forEach(reponse => query.mockResolvedValueOnce(reponse));
    return { svc: new RhService({ query } as any), query };
  }

  it('inclut les heures supplémentaires une seule fois dans le brut', async () => {
    const { svc, query } = service([[employe], [{ total_h: 160, total_sup: 10 }], [{ jours: 0 }], [{ statut: 'BROUILLON' }]]);
    await svc.genererFichePaie(dto);
    expect(query.mock.calls[3][1].slice(3)).toEqual(['160.00', '10.00', '0.00', '3350.00', '1507.50', '100.00', '502.50']);
    expect(query.mock.calls[3][0]).toContain("WHERE fiches_paie.statut='BROUILLON'");
  });

  it('refuse de générer une fiche sans présences', async () => {
    const { svc, query } = service([[employe], [{ total_h: null, total_sup: null }], [{ jours: 0 }]]);
    await expect(svc.genererFichePaie(dto)).rejects.toBeInstanceOf(BadRequestException);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('refuse des heures supplémentaires supérieures aux heures totales', async () => {
    const { svc } = service([[employe], [{ total_h: 8, total_sup: 10 }], [{ jours: 0 }]]);
    await expect(svc.genererFichePaie(dto)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('préserve une fiche déjà validée', async () => {
    const { svc } = service([[employe], [{ total_h: 160, total_sup: 10 }], [{ jours: 0 }], []]);
    await expect(svc.genererFichePaie(dto)).rejects.toBeInstanceOf(ConflictException);
  });
});
