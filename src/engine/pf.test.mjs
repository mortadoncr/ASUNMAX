import { parseCard } from './cards.js'; import { advise } from './advisor.js'; import { Profiles } from './profiles.js';
const C = (s) => s.split(' ').map(parseCard); const pr = new Profiles();
const st = (cards, stack, call = 10, tour = false) => ({ tournament: tour, board: [], pot: 15, currentBet: 10, bb: 10,
  hero: { name: 'Moi', cards: C(cards), stack, roundBet: 0 }, opponents: [{ name: 'A', stack: 1000, roundBet: 10, actions: [] }, { name: 'B', stack: 1000, roundBet: 5, actions: [] }] });
for (const [c, s] of [['As 9d', 80], ['7h 2c', 80], ['Kh 9h', 60], ['Qs Jd', 400]]) { const a = advise(st(c, s), pr); console.log(c, s / 10 + 'BB →', a.label, '|', a.why.slice(0, 90)); }
const call = { tournament: true, board: [], pot: 1015, currentBet: 1000, bb: 10, hero: { name: 'Moi', cards: C('Ah 9c'), stack: 1000, roundBet: 0 }, opponents: [{ name: 'A', stack: 0, roundBet: 1000, actions: [{ street: 'preflop', action: 'raise' }] }] };
console.log('tournoi, face à un tapis :', advise(call, pr).label, '|', advise({ ...call, tournament: false }, pr).label);
