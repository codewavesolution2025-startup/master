export type Intention = 'PRIORITES' | 'MAINTENANCE' | 'PRODUCTION' | 'QUALITE' | 'STOCK' | 'OF' | 'INCONNUE';

export function identifierIntention(question: string): Intention {
  const q = question.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/\b(creer|supprimer|modifier|lancer|valider|confirmer|arreter|demarrer|execute|executer)\b/.test(q)) return 'INCONNUE';
  if (/\b(of|ordres? de fabrication)\b/.test(q) && !/\b(machine|maintenance|robot|alarme|panne)\b/.test(q)) return 'OF';
  if (/\b(que dois.je faire|quoi faire|priorites|prioritaire|prioritaires|aujourd.hui|synthese|bilan|risques)\b/.test(q) &&
      !/\b(machine|maintenance|robot|alarme|panne)\b/.test(q)) return 'PRIORITES';
  if (/\b(maintenance|panne|alarme|defaut|machine|robot|intervention)\b/.test(q)) return 'MAINTENANCE';
  if (/\b(qualite|rebut|rebuts|tolerance|derive|controle|non.conformite|nc)\b/.test(q)) return 'QUALITE';
  if (/\b(stock|stocks|rupture|ruptures|approvisionnement|article|articles)\b/.test(q)) return 'STOCK';
  if (/\b(of|ordres? de fabrication|retard|retards)\b/.test(q)) return 'OF';
  if (/\b(production|cadence|ralentit|ralentissement|rendement|produit)\b/.test(q)) return 'PRODUCTION';
  return 'INCONNUE';
}
