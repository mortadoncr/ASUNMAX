// Évaluateur de mains : meilleure combinaison de 5 cartes parmi 5 à 7.
// Carte = { r: 2..14, s: 0..3 }. Score plus grand = meilleure main.
export const P = [1, 15, 225, 3375, 50625, 759375];
const score = (cat, ks) => { let s = cat * P[5]; for (let i = 0; i < 5; i++) s += (ks[i] || 0) * P[4 - i]; return s; };

function straightHigh(mask) {
  for (let h = 14; h >= 5; h--) {
    let ok = true;
    for (let k = 0; k < 5; k++) { let r = h - k; if (r === 1) r = 14; if (!(mask & (1 << r))) { ok = false; break; } }
    if (ok) return h;
  }
  return 0;
}

export function evaluate(cards) {
  const rc = new Array(15).fill(0), sm = [0, 0, 0, 0], sl = [[], [], [], []];
  let mask = 0;
  for (const c of cards) { rc[c.r]++; sm[c.s] |= 1 << c.r; sl[c.s].push(c.r); mask |= 1 << c.r; }
  for (let s = 0; s < 4; s++) if (sl[s].length >= 5) { const sf = straightHigh(sm[s]); if (sf) return score(8, [sf]); }
  const quads = [], trips = [], pairs = [];
  for (let r = 14; r >= 2; r--) { if (rc[r] === 4) quads.push(r); else if (rc[r] === 3) trips.push(r); else if (rc[r] === 2) pairs.push(r); }
  const kick = (excl, n) => { const ks = []; for (let r = 14; r >= 2 && ks.length < n; r--) if (rc[r] && !excl.includes(r)) ks.push(r); return ks; };
  if (quads.length) return score(7, [quads[0], ...kick([quads[0]], 1)]);
  if (trips.length && (trips.length >= 2 || pairs.length)) return score(6, [trips[0], Math.max(trips[1] || 0, pairs[0] || 0)]);
  for (let s = 0; s < 4; s++) if (sl[s].length >= 5) return score(5, sl[s].slice().sort((a, b) => b - a).slice(0, 5));
  const st = straightHigh(mask); if (st) return score(4, [st]);
  if (trips.length) return score(3, [trips[0], ...kick([trips[0]], 2)]);
  if (pairs.length >= 2) return score(2, [pairs[0], pairs[1], ...kick([pairs[0], pairs[1]], 1)]);
  if (pairs.length) return score(1, [pairs[0], ...kick([pairs[0]], 3)]);
  return score(0, kick([], 5));
}

export const category = (s) => Math.floor(s / P[5]);
export const topRank = (s) => Math.floor(s / P[4]) % 15;

const CAT = ['Hauteur', 'Paire', 'Double paire', 'Brelan', 'Quinte', 'Couleur', 'Full', 'Carré', 'Quinte flush'];
const RN = { 14: 'As', 13: 'Roi', 12: 'Dame', 11: 'Valet' };
const RP = { 14: 'As', 13: 'Rois', 12: 'Dames', 11: 'Valets' };
const rn = (r) => RN[r] || String(r), rp = (r) => RP[r] || String(r);
export function describe(s) {
  const c = category(s), r = topRank(s);
  switch (c) {
    case 0: return `Hauteur ${rn(r)}`;
    case 1: return `Paire de ${rp(r)}`;
    case 2: return `Double paire (${rp(r)} et ${rp(Math.floor(s / P[3]) % 15)})`;
    case 3: return `Brelan de ${rp(r)}`;
    case 4: return `Quinte hauteur ${rn(r)}`;
    case 5: return `Couleur hauteur ${rn(r)}`;
    case 6: return `Full aux ${rp(r)}`;
    case 7: return `Carré de ${rp(r)}`;
    default: return r === 14 ? 'Quinte flush royale' : `Quinte flush hauteur ${rn(r)}`;
  }
}
export { CAT as CATEGORY_NAMES };
