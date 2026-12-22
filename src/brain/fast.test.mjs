import { evalIds } from './fast.js'; import { evaluate } from '../engine/evaluator.js'; import { DECK } from '../engine/cards.js';
import { JAM, CALL, maxStack, share } from './nash.js';
const pick = () => { const u = new Set(); while (u.size < 9) u.add((Math.random() * 52) | 0); return [...u]; };
let bad = 0; const N = 150000;
for (let i = 0; i < N; i++) { const c = pick(), n = 5 + (i % 3), x = c.slice(0, n), y = [...c.slice(0, n - 2), c[7], c[8]];
  if (Math.sign(evalIds(x) - evalIds(y)) !== Math.sign(evaluate(x.map((k) => DECK[k])) - evaluate(y.map((k) => DECK[k])))) bad++; }
const c = (r, s) => ('23456789TJQKA'.indexOf(r)) * 4 + s;
console.log('évaluateur rapide :', bad === 0 ? 'OK' : `ERREUR ${bad}`, N, 'comparaisons');
console.log('tapis à 2 joueurs, 10 BB :', [JAM, CALL].map((t) => (share(t, 1, 10) * 100).toFixed(1) + ' %').join(' / payer '), '| 72o', maxStack(JAM, 1, c('7', 0), c('2', 1)), '| K2o', maxStack(JAM, 1, c('K', 0), c('2', 1)), '| bouton 10 BB', (share(JAM, 2, 10) * 100).toFixed(1));
if (bad) process.exit(1);
