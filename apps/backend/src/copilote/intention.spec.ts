import { identifierIntention } from './intention';

describe('questions du copilote', () => {
  it.each([
    ['Que dois-je faire aujourd’hui ?', 'PRIORITES'], ['Pourquoi la production ralentit-elle ?', 'PRODUCTION'],
    ['Quelle machine nécessite une intervention ?', 'MAINTENANCE'], ['Quelles dérives qualité surveiller ?', 'QUALITE'],
    ['Quels articles sont en rupture ?', 'STOCK'], ['Quels OF sont prioritaires ?', 'OF'],
    ['Créer un OF', 'INCONNUE'], ['Bonjour', 'INCONNUE'],
  ])('%s', (q, attendu) => expect(identifierIntention(q)).toBe(attendu));
});
