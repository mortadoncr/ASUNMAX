export const RANKS = '23456789TJQKA';
export const SUITS = ['s', 'h', 'd', 'c']; // pique, cœur, carreau, trèfle
export const SUIT_SYM = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const cid = (c) => (c.r - 2) * 4 + c.s;
export const DECK = []; for (let r = 2; r <= 14; r++) for (let s = 0; s < 4; s++) DECK.push({ r, s });
export const cardStr = (c) => RANKS[c.r - 2] + SUITS[c.s];
export function parseCard(str) {
  // accepte "Ah", "10h", "Td", "A♥", "a h"
  if (!str) return null;
  let t = String(str).trim().replace(/\s+/g, '').replace('10', 'T').replace('♠', 's').replace('♥', 'h').replace('♦', 'd').replace('♣', 'c');
  if (t.length !== 2) return null;
  const r = RANKS.indexOf(t[0].toUpperCase()) + 2, s = SUITS.indexOf(t[1].toLowerCase());
  return r >= 2 && s >= 0 ? { r, s } : null;
}
export function newDeck() { return DECK.map((c) => ({ ...c })); }
export function shuffle(a) {
  const buf = new Uint32Array(a.length); crypto.getRandomValues(buf);
  for (let i = a.length - 1; i > 0; i--) { const j = buf[i] % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
