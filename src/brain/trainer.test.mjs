// Vérifie que le moteur se note toujours « bon » lui-même et que les mauvais coups évidents coûtent cher.
import { Table } from '../table/game.js'; import { botDecide } from '../table/bots.js'; import { Profiles } from '../engine/profiles.js'; import { parseCard } from '../engine/cards.js';
import { think } from './brain.js'; import { stateFor } from './state.js'; import { grade, kind } from './trainer.js';
const pr = new Profiles(null), t = new Table({ sb: 5, bb: 10, startStack: 400 }); ['solide', 'roc', 'requin', 'station'].forEach((s) => t.addPlayer({ name: s, style: s }));
let n = 0, bad = 0, sum = {}, self = 0;
for (let i = 0; i < 500; i++) { for (const p of t.players) p.stack = 400; t.startHand(); while (!t.hand.ended) { const p = t.toAct(); if (p === t.players[0]) {
  const a = think(stateFor(t, p), pr, { iters: 1500 }), ctx = { bb: 10, street: t.hand.street, pot: t.pot() };
  const g = grade(a, { action: a.kind, amount: a.amount, allIn: a.action === 'allin' }, ctx); n++; if (g.level !== 'bon') { bad++; console.log(g, a.label); }
  for (const k of ['fold', 'check', 'call']) { const v = a.evOf(k, 0); if (v !== null && !Number.isFinite(v)) throw new Error('valeur invalide ' + k); if (v !== null && a.street !== 'preflop' && a.evOf(a.kind, a.amount) != null) self = Math.max(self, (v - a.evOf(a.kind, a.amount)) / t.pot()); }
} const d = botDecide(t, p, 0); if (t.act(p.id, d.action, d.amount)) t.act(p.id, 'call'); } }
const c = (s) => s.split(' ').map(parseCard);
const st = (cards, board, pot, cur) => ({ street: 'river', board: c(board), pot, currentBet: cur, minRaiseTo: Math.max(10, cur * 2), bb: 10, dealt: 2, behind: 0, inPosition: true, hero: { name: 'x', cards: c(cards), stack: 300, roundBet: 0, actions: [] }, opponents: [{ name: 'y', stack: 300, roundBet: cur, actions: [] }] });
const nuts = think(st('Ah Kh', 'Qh Jh Th 2c 3d', 200, 100), pr), air = think(st('2h 4d', 'Qs Js Ts 9c Kd', 200, 200), pr);
const f = grade(nuts, { action: 'fold', amount: 0 }, { bb: 10, street: 'river', pot: 200 }), k = grade(air, { action: 'call', amount: 200 }, { bb: 10, street: 'river', pot: 200 });
console.log('coucher la quinte royale :', f.level, f.cost.toFixed(1), 'BB | payer avec rien :', k.level, k.cost.toFixed(1), 'BB');
console.log('entraîneur :', bad === 0 && f.level === 'grosse' && k.level === 'grosse' ? 'OK' : 'ERREUR', n, 'coups, écart max d\'une option ignorée', (self * 100).toFixed(1), '% du pot');
if (bad || f.level !== 'grosse' || k.level !== 'grosse') process.exit(1);
