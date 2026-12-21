import { evaluate } from './evaluator.js';
import { COMBOS } from './preflop.js';
import { DECK, cid } from './cards.js';
// Equity du héros contre des adversaires dont la main est tirée dans une range.
// opps: [{ pct: 0..1 (top % des mains), accept?: (cards, board) => proba de garder la main }]
export function simulate({ hero, board, opps, iters = 1500 }) {
  const dead = new Uint8Array(52); for (const c of [...hero, ...board]) dead[cid(c)] = 1;
  const need = 5 - board.length; let total = 0;
  for (let it = 0; it < iters; it++) {
    const used = dead.slice(); const hands = [];
    for (const o of opps) {
      const N = Math.max(1, Math.min(COMBOS.length, Math.round(o.pct * COMBOS.length)));
      let pick = null;
      for (let t = 0; t < 30; t++) {
        const cmb = COMBOS[(Math.random() * N) | 0];
        if (used[cmb.a] || used[cmb.b]) continue;
        if (!pick) pick = cmb;
        if (!o.accept || Math.random() < o.accept(cmb.cards, board)) { pick = cmb; break; }
      }
      if (!pick) { let a, b; do { a = (Math.random() * 52) | 0; b = (Math.random() * 52) | 0; } while (a === b || used[a] || used[b]); pick = { a, b, cards: [DECK[a], DECK[b]] }; }
      used[pick.a] = used[pick.b] = 1; hands.push(pick.cards);
    }
    const fb = board.slice();
    for (let k = 0; k < need; k++) { let x; do { x = (Math.random() * 52) | 0; } while (used[x]); used[x] = 1; fb.push(DECK[x]); }
    const hs = evaluate([...hero, ...fb]); let ties = 0, beat = false;
    for (const h of hands) { const s = evaluate([...h, ...fb]); if (s > hs) { beat = true; break; } if (s === hs) ties++; }
    if (!beat) total += 1 / (ties + 1);
  }
  return total / iters;
}
// Force d'une main montrée au showdown contre une main aléatoire (énumération exacte).
export function strengthVsRandom(cards, board) {
  const dead = new Uint8Array(52); for (const c of [...cards, ...board]) dead[cid(c)] = 1;
  const hs = evaluate([...cards, ...board]); let w = 0, n = 0;
  for (let a = 0; a < 52; a++) { if (dead[a]) continue; for (let b = a + 1; b < 52; b++) { if (dead[b]) continue; const s = evaluate([DECK[a], DECK[b], ...board]); w += s < hs ? 1 : s === hs ? 0.5 : 0; n++; } }
  return w / n;
}
