// Historique lu dans le panneau HISTORY du site : chaque main terminée est enregistrée UNE fois
// dans les profils, avec les vraies actions de tous les joueurs (plus fiable que la déduction image par image).
import { parseCard } from '../engine/cards.js';

const STREET = { p: 'preflop', f: 'flop', t: 'turn', r: 'river' };
const SEEN_KEY = 'poker-ia-hist-seen';

export class HistoryBook {
  constructor(profiles) {
    this.profiles = profiles;
    try { this.seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { this.seen = new Set(); }
    this.pending = new Map(); // id -> { board, lines: Map }
  }
  // hs = réponse du modèle ; renvoie les mains enregistrées
  ingest(hs) {
    const done = [];
    for (const h of hs || []) {
      const id = String(h.id || '').replace(/\s/g, '');
      if (id.length < 4 || this.seen.has(id)) continue;
      const cur = this.pending.get(id) || { board: [], lines: new Map(), order: 0 };
      if ((h.b || []).length > cur.board.length) cur.board = h.b;
      for (const l of h.l || []) {
        if (!l.n) continue;
        const k = `${l.s}|${l.n}|${l.a}|${l.x ?? ''}`;
        if (!cur.lines.has(k)) cur.lines.set(k, { ...l, i: cur.order++ });
        else if (l.c?.length) cur.lines.get(k).c = l.c;
      }
      this.pending.set(id, cur);
      // Une main est complète quand on voit le gagnant (et des actions avant)
      const lines = [...cur.lines.values()];
      if (lines.some((x) => x.a === 'win') && lines.some((x) => x.s === 'p' && !['sb', 'bb'].includes(x.a))) {
        const sum = summarize(lines, cur.board);
        if (sum) { this.profiles.recordHand(sum); done.push({ id, players: sum.players.length, actions: sum.actions.length }); }
        this.seen.add(id); this.pending.delete(id);
      }
    }
    if (done.length) localStorage.setItem(SEEN_KEY, JSON.stringify([...this.seen].slice(-1500)));
    // on ne garde pas indéfiniment les mains incomplètes
    if (this.pending.size > 12) for (const k of [...this.pending.keys()].slice(0, this.pending.size - 12)) this.pending.delete(k);
    return done;
  }
}

// Lignes d'une main -> résumé attendu par Profiles.recordHand
export function summarize(lines, board) {
  lines = lines.slice().sort((a, b) => a.i - b.i);
  const names = [...new Set(lines.map((l) => l.n))];
  const invested = Object.fromEntries(names.map((n) => [n, 0]));
  const actions = [], folded = new Set(), showdown = [], winners = [], won = {};
  let street = null, level = {}, maxLevel = 0;
  for (const l of lines) {
    if (l.s === 'd') {
      if (l.a === 'win') { winners.push(l.n); won[l.n] = (won[l.n] || 0) + (l.x || 0); }
      if (l.c?.length === 2) { const c = l.c.map(parseCard); if (c.every(Boolean)) showdown.push({ name: l.n, cards: c }); }
      continue;
    }
    if (l.a === 'win') { winners.push(l.n); won[l.n] = (won[l.n] || 0) + (l.x || 0); continue; }
    if (l.a === 'show' || l.a === 'muck') { if (l.c?.length === 2) { const c = l.c.map(parseCard); if (c.every(Boolean)) showdown.push({ name: l.n, cards: c }); } continue; }
    if (l.s !== street) { // nouvelle rue : on encaisse les mises de la précédente
      for (const [n, v] of Object.entries(level)) invested[n] += v;
      street = l.s; level = {}; maxLevel = 0;
    }
    const mine = level[l.n] || 0, x = l.x ?? 0;
    if (l.a === 'sb' || l.a === 'bb') { level[l.n] = x; maxLevel = Math.max(maxLevel, x); continue; }
    const toCall = Math.max(0, maxLevel - mine);
    if (l.a === 'fold') folded.add(l.n);
    if (['call', 'bet', 'raise'].includes(l.a)) { level[l.n] = Math.max(mine, l.a === 'call' ? Math.max(x, maxLevel) : x); maxLevel = Math.max(maxLevel, level[l.n]); }
    actions.push({ name: l.n, street: STREET[l.s] || 'preflop', action: l.a, toCall, timeMs: null });
  }
  for (const [n, v] of Object.entries(level)) invested[n] += v;
  if (!actions.length) return null;
  const pre = new Set(actions.filter((a) => a.street === 'preflop' && a.action === 'fold').map((a) => a.name));
  const sawFlop = (board?.length >= 3 || actions.some((a) => a.street !== 'preflop')) ? names.filter((n) => !pre.has(n)) : [];
  const players = names.map((name) => ({ name, delta: Math.round(((won[name] || 0) - invested[name]) * 10) / 10 }));
  return { players, actions, sawFlop, showdown, board: (board || []).map(parseCard).filter(Boolean), winners };
}
