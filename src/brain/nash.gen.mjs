// Calcule les tableaux « tapis ou se coucher » à l'équilibre (approximation : un seul payeur à la fois, sans ante).
// Usage : node src/brain/nash.gen.mjs > src/brain/nash.js
import { evalMasks } from './fast.js';
const H = [], idx = (hi, lo, s) => (hi === lo ? hi * 13 + hi : s ? hi * 13 + lo : lo * 13 + hi);
for (let i = 0; i < 169; i++) { const a = Math.floor(i / 13), b = i % 13; H[i] = a === b ? { hi: a, lo: a, s: false, n: 6 } : a > b ? { hi: a, lo: b, s: true, n: 4 } : { hi: b, lo: a, s: false, n: 12 }; }
let seed = 12345; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const E = Array.from({ length: 169 }, () => new Float32Array(169)), used = new Uint8Array(52);
const deal = (h) => { for (let k = 0; k < 50; k++) { const s1 = (rnd() * 4) | 0; let s2 = h.s ? s1 : (rnd() * 4) | 0; if (!h.s && s1 === s2) continue; const a = h.hi * 4 + s1, b = h.lo * 4 + s2; if (used[a] || used[b]) continue; used[a] = used[b] = 1; return [a, b]; } return null; };
for (let i = 0; i < 169; i++) for (let j = i; j < 169; j++) {
  let w = 0, n = 0;
  for (let t = 0; t < 1200; t++) {
    used.fill(0); const x = deal(H[i]), y = deal(H[j]); if (!x || !y) continue;
    const m = [0, 0, 0, 0], p = [0, 0, 0, 0], q = [0, 0, 0, 0];
    for (let k = 0; k < 5; k++) { let c; do c = (rnd() * 52) | 0; while (used[c]); used[c] = 1; m[c & 3] |= 1 << (c >> 2); }
    for (const c of x) p[c & 3] |= 1 << (c >> 2); for (const c of y) q[c & 3] |= 1 << (c >> 2);
    const A = evalMasks(m[0] | p[0], m[1] | p[1], m[2] | p[2], m[3] | p[3]), B = evalMasks(m[0] | q[0], m[1] | q[1], m[2] | q[2], m[3] | q[3]);
    w += A > B ? 1 : A === B ? 0.5 : 0; n++;
  }
  E[i][j] = i === j ? 0.5 : w / n; E[j][i] = 1 - E[i][j];
}
const W = H.map((h) => h.n / 1326), JAM = {}, CALL = {};
for (let n = 1; n <= 5; n++) {
  const jm = new Array(169).fill(0), cm = new Array(169).fill(0);
  const stop = new Uint8Array(169), stopC = new Uint8Array(169);
  for (let S = 1; S <= 15; S++) {
    const post = Array.from({ length: n }, (_, j) => (j === n - 1 ? 1 : j === n - 2 ? 0.5 : 0)), own = n === 1 ? 0.5 : 0;
    const jam = new Float64Array(169).fill(1), call = post.map(() => new Float64Array(169).fill(0.3));
    for (let it = 1; it <= 400; it++) {
      const lr = 1 / (it + 1), pj = jam.reduce((s, x, i) => s + x * W[i], 0);
      for (let j = 0; j < n; j++) for (let h = 0; h < 169; h++) {
        let e = 0; for (let k = 0; k < 169; k++) e += jam[k] * W[k] * E[h][k];
        e /= pj || 1; const dead = 1.5 - own - post[j];
        const good = e * (2 * S + dead) - (S - post[j]) > 0 ? 1 : 0; call[j][h] += (good - call[j][h]) * lr;
      }
      const pc = call.map((c) => c.reduce((s, x, i) => s + x * W[i], 0));
      for (let h = 0; h < 169; h++) {
        let ev = 0, reach = 1;
        for (let j = 0; j < n; j++) {
          let e = 0; for (let k = 0; k < 169; k++) e += call[j][k] * W[k] * E[h][k];
          ev += reach * (e * (2 * S + 1.5 - own - post[j]) - pc[j] * (S - own)); reach *= 1 - pc[j];
        }
        ev += reach * 1.5; jam[h] += ((ev > 0 ? 1 : 0) - jam[h]) * lr;
      }
    }
    for (let h = 0; h < 169; h++) { if (!stop[h] && jam[h] > 0.5) jm[h] = S; else stop[h] = 1; if (!stopC[h] && call[n - 1][h] > 0.5) cm[h] = S; else stopC[h] = 1; }
  }
  JAM[n] = jm.map((x) => x.toString(16)).join(''); CALL[n] = cm.map((x) => x.toString(16)).join('');
}
console.log(`// Généré par nash.gen.mjs. Par nombre de joueurs derrière (1 à 5) : tapis maximum (en BB, hexadécimal, f = 15 ou plus)
// jusqu'auquel la main fait tapis (JAM) ou paye un tapis de grosse blinde (CALL). Index : rang haut × 13 + rang bas si assorti, l'inverse sinon.
export const JAM = ${JSON.stringify(JAM)};\nexport const CALL = ${JSON.stringify(CALL)};
export const idx169 = (a, b) => { const x = a >> 2, y = b >> 2, hi = Math.max(x, y), lo = Math.min(x, y); return x === y ? x * 14 : (a & 3) === (b & 3) ? hi * 13 + lo : lo * 13 + hi; };
export const maxStack = (table, n, a, b) => parseInt(table[Math.max(1, Math.min(5, n))][idx169(a, b)], 16);
export const share = (table, n, S) => { let s = 0; const t = table[Math.max(1, Math.min(5, n))]; for (let i = 0; i < 169; i++) { const a = Math.floor(i / 13), b = i % 13; if (parseInt(t[i], 16) >= S) s += a === b ? 6 : a > b ? 4 : 12; } return s / 1326; };`);
