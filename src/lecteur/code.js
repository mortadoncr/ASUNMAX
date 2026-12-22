// Le code affiché par NOTRE table et lu par l'appli iPhone : uniquement ce que le joueur voit déjà à l'écran.
import { cardStr, parseCard } from '../engine/cards.js';
const V = 'PKT1', ST = ['preflop', 'flop', 'turn', 'river'], AC = ['fold', 'check', 'call', 'bet', 'raise'];
const b36 = (x) => Math.round(x).toString(36), cards = (l) => (l || []).map(cardStr).join(''), uncards = (s) => (s.match(/../g) || []).map(parseCard);
export function encode(table, me, { game = 0, tournament = false } = {}) {
  const h = table.hand, ps = table.players, at = (id) => ps.findIndex((p) => p.id === id);
  const shown = h.result?.shown || [];
  const o = [V, game, h.number, h.ended ? 1 : 0, table.bb, tournament ? 1 : 0, ST.indexOf(h.street), cards(h.board), h.currentBet, h.minRaise, at(me.id), cards(me.cards), at(table.buttonId), at(h.bbId), h.toActIdx,
    ps.map((p) => [p.name, p.stack, p.roundBet, p.totalBet, (p.inHand ? 1 : 0) + (p.folded ? 2 : 0) + (p.allIn ? 4 : 0) + (h.sawFlop.includes(p.name) ? 8 : 0), h.startStacks[p.id]]),
    h.actions.map((a) => [at(a.pid) + '' + ST.indexOf(a.street) + AC.indexOf(a.action) + (a.allIn ? 1 : 0), b36(a.amount), b36(a.toCall), b36((a.timeMs || 0) / 100)].join('.')).join('_'),
    h.ended ? [shown.map((s) => at(s.id) + cards(s.cards)), h.result.winners.map((w) => [at(w.id), w.amount])] : 0];
  return JSON.stringify(o).replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}
// Reconstruit un objet « table » suffisant pour stateFor(). Renvoie null si ce n'est pas un code de notre table.
export function decode(text) {
  if (!String(text).startsWith(`["${V}"`)) return null;
  let o; try { o = JSON.parse(text); } catch { return null; }
  const [, game, number, ended, bb, tournament, st, board, currentBet, minRaise, meI, mine, btn, bbI, toActIdx, pl, acts, end] = o;
  const players = pl.map(([name, stack, roundBet, totalBet, f, start], id) => ({ id, name, stack, roundBet, totalBet, start, inHand: !!(f & 1), folded: !!(f & 2), allIn: !!(f & 4), sawFlop: !!(f & 8), cards: id === meI ? uncards(mine) : [] }));
  const actions = acts ? acts.split('_').map((s) => { const [k, a, c, t] = s.split('.'); return { pid: +k[0], name: players[+k[0]].name, street: ST[+k[1]], action: AC[+k[2]], allIn: k[3] === '1', amount: parseInt(a, 36), toCall: parseInt(c, 36), timeMs: parseInt(t, 36) * 100 }; }) : [];
  const table = { bb, players, buttonId: btn, pot: () => players.reduce((s, p) => s + (p.inHand ? p.totalBet : 0), 0), hand: { number, ended: !!ended, street: ST[st], board: uncards(board), currentBet, minRaise, bbId: bbI, toActIdx, actions } };
  const summary = ended ? { players: players.filter((p) => p.inHand).map((p) => ({ name: p.name, delta: p.stack - p.start })), actions, sawFlop: players.filter((p) => p.sawFlop).map((p) => p.name), board: uncards(board),
    showdown: end[0].map((s) => ({ name: players[+s[0]].name, cards: uncards(s.slice(1)) })), winners: end[1].map(([i]) => players[i].name) } : null;
  return { table, me: players[meI], tournament: !!tournament, key: `${game}|${number}`, step: actions.length, myTurn: !ended && toActIdx === meI, summary, winners: ended ? end[1].map(([i, amount]) => ({ name: players[i].name, amount })) : [] };
}
