// Classement des 1326 mains de départ (formule de Chen) pour modéliser les ranges.
import { DECK } from './cards.js';
function chen(a, b) {
  const hi = Math.max(a.r, b.r), lo = Math.min(a.r, b.r);
  const pts = (r) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  let s;
  if (hi === lo) s = Math.max(5, pts(hi) * 2);
  else {
    s = pts(hi); if (a.s === b.s) s += 2;
    const gap = hi - lo - 1; s -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && hi < 12) s += 1;
  }
  return Math.ceil(s) + hi / 100 + lo / 1000;
}
export const COMBOS = [];
for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) COMBOS.push({ a, b, cards: [DECK[a], DECK[b]], score: chen(DECK[a], DECK[b]) });
COMBOS.sort((x, y) => y.score - x.score);
const PCT = new Float32Array(52 * 52);
COMBOS.forEach((c, i) => { PCT[c.a * 52 + c.b] = PCT[c.b * 52 + c.a] = (i + 1) / COMBOS.length; });
export const percentile = (id1, id2) => PCT[id1 * 52 + id2]; // 0.01 = top 1 %
const R = '23456789TJQKA';
export function shortName(c1, c2) {
  const [h, l] = c1.r >= c2.r ? [c1, c2] : [c2, c1];
  return R[h.r - 2] + R[l.r - 2] + (h.r === l.r ? '' : h.s === l.s ? 's' : 'o');
}
