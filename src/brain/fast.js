// Évaluateur rapide : une main = 4 masques de 13 bits (un par couleur). Même ordre que evaluator.js.
import { COMBOS } from '../engine/preflop.js';
const N = 8192, bits = new Uint8Array(N), top1 = new Uint16Array(N), top2 = new Uint16Array(N), top3 = new Uint16Array(N), top5 = new Uint16Array(N), str8 = new Uint16Array(N);
for (let m = 1; m < N; m++) {
  bits[m] = bits[m >> 1] + (m & 1);
  let x = m, out = 0, k = 0;
  for (let b = 12; b >= 0; b--) if (x & (1 << b)) { out |= 1 << b; k++; if (k <= 1) top1[m] = out; if (k <= 2) top2[m] = out; if (k <= 3) top3[m] = out; if (k <= 5) top5[m] = out; }
  for (let h = 12; h >= 3; h--) { const need = h === 3 ? 0b1000000001111 : 0b11111 << (h - 4); if ((m & need) === need) { str8[m] = 1 << h; break; } }
}
export function evalMasks(a, b, c, d) {
  const all = a | b | c | d;
  const f = bits[a] > 4 ? a : bits[b] > 4 ? b : bits[c] > 4 ? c : bits[d] > 4 ? d : 0;
  if (f && str8[f]) return (8 << 26) | str8[f];
  const two = (a & b) | (a & c) | (a & d) | (b & c) | (b & d) | (c & d);
  if (two) {
    const three = (a & b & c) | (a & b & d) | (a & c & d) | (b & c & d);
    if (three) {
      const four = a & b & c & d;
      if (four) return (7 << 26) | (four << 13) | top1[all ^ four];
      const t = top1[three], rest = two & ~t;
      if (rest) return (6 << 26) | (t << 13) | top1[rest];
    }
  }
  if (f) return (5 << 26) | top5[f];
  if (str8[all]) return (4 << 26) | str8[all];
  if (two) {
    const t3 = (a & b & c) | (a & b & d) | (a & c & d) | (b & c & d);
    if (t3) return (3 << 26) | (t3 << 13) | top2[all ^ t3];
    const p = top2[two];
    return p === top1[two] ? (1 << 26) | (p << 13) | top3[all ^ p] : (2 << 26) | (p << 13) | top1[all & ~p];
  }
  return top5[all];
}
export function evalIds(ids, n = ids.length) { const m = [0, 0, 0, 0]; for (let i = 0; i < n; i++) m[ids[i] & 3] |= 1 << (ids[i] >> 2); return evalMasks(m[0], m[1], m[2], m[3]); }

export const NC = COMBOS.length, CA = Uint8Array.from(COMBOS, (c) => c.a), CB = Uint8Array.from(COMBOS, (c) => c.b);
// Rang de chaque main possible sur un board : 0 = la pire, 1 = la meilleure (tirages comptés avant la rivière)
const cache = new Map();
export function boardRank(ids) {
  const key = ids.join(); if (cache.has(key)) return cache.get(key);
  const dead = new Uint8Array(52); for (const x of ids) dead[x] = 1;
  const m = [0, 0, 0, 0]; for (const x of ids) m[x & 3] |= 1 << (x >> 2);
  const live = [], sc = new Float64Array(NC);
  for (let i = 0; i < NC; i++) {
    const a = CA[i], b = CB[i]; if (dead[a] || dead[b]) { sc[i] = -1; continue; }
    const k = m.slice(); k[a & 3] |= 1 << (a >> 2); k[b & 3] |= 1 << (b >> 2);
    sc[i] = evalMasks(k[0], k[1], k[2], k[3]); live.push(i);
  }
  const s = Float64Array.from(live, (i) => sc[i]).sort(), rank = new Float32Array(NC).fill(-1);
  const lower = (v) => { let lo = 0, hi = s.length; while (lo < hi) { const q = (lo + hi) >> 1; if (s[q] < v) lo = q + 1; else hi = q; } return lo; };
  const upper = (v) => { let lo = 0, hi = s.length; while (lo < hi) { const q = (lo + hi) >> 1; if (s[q] <= v) lo = q + 1; else hi = q; } return lo; };
  const memo = new Map();
  for (const i of live) {
    const v = sc[i]; let r = memo.get(v); if (r === undefined) { r = (lower(v) + upper(v)) / 2 / s.length; memo.set(v, r); }
    if (ids.length < 5 && v < 4 << 26) {
      const a = CA[i], b = CB[i], left = 5 - ids.length;
      const k = m.slice(); k[a & 3] |= 1 << (a >> 2); k[b & 3] |= 1 << (b >> 2);
      let extra = 0;
      if ((bits[k[a & 3]] === 4 && bits[m[a & 3]] < 4) || (bits[k[b & 3]] === 4 && bits[m[b & 3]] < 4)) extra = 0.17 * left;
      const all = k[0] | k[1] | k[2] | k[3], bd = m[0] | m[1] | m[2] | m[3]; let outs = 0;
      for (let q = 0; q < 13; q++) if (!(all & (1 << q)) && str8[all | (1 << q)] && !str8[bd | (1 << q)]) outs++;
      extra += Math.min(outs, 2) * 0.07 * left;
      r = r + (1 - r) * Math.min(0.6, extra);
    }
    rank[i] = r;
  }
  if (cache.size > 40) cache.clear();
  cache.set(key, rank); return rank;
}
