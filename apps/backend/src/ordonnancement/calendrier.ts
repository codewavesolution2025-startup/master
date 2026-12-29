export interface Plage { debut: number; fin: number }
export interface HorairePoste { jour: number; debut: string; fin: string }

/** Horaires locaux du serveur, avec prise en charge des postes de nuit. */
export function plagesPoste(horaires: HorairePoste[], fermetures: Plage[], debut: number, fin: number): Plage[] {
  const plages: Plage[] = [];
  if (!horaires.length) plages.push({ debut, fin });
  else {
    const jour = new Date(debut); jour.setHours(0, 0, 0, 0); jour.setDate(jour.getDate() - 1);
    const heure = (d: Date, h: string) => {
      const [hh, mm, ss = 0] = h.split(':').map(Number);
      const t = new Date(d); t.setHours(hh, mm, ss, 0); return t;
    };
    while (jour.getTime() < fin) {
      const numero = (jour.getDay() + 6) % 7 + 1;
      for (const h of horaires.filter(x => Number(x.jour) === numero)) {
        const a = heure(jour, h.debut), b = heure(jour, h.fin);
        if (b.getTime() <= a.getTime()) b.setDate(b.getDate() + 1);
        const p = { debut: Math.max(debut, a.getTime()), fin: Math.min(fin, b.getTime()) };
        if (p.fin > p.debut) plages.push(p);
      }
      jour.setDate(jour.getDate() + 1);
    }
  }
  const fusion: Plage[] = [];
  for (const p of plages.sort((a, b) => a.debut - b.debut)) {
    const dernier = fusion[fusion.length - 1];
    if (dernier && p.debut <= dernier.fin) dernier.fin = Math.max(dernier.fin, p.fin);
    else fusion.push({ ...p });
  }
  return fermetures.reduce((restantes, f) => restantes.flatMap(p => {
    if (f.fin <= p.debut || f.debut >= p.fin) return [p];
    return [{ debut: p.debut, fin: Math.min(p.fin, f.debut) }, { debut: Math.max(p.debut, f.fin), fin: p.fin }]
      .filter(x => x.fin > x.debut);
  }), fusion);
}
