// Ce qu'un joueur voit de NOTRE table (jamais les cartes des autres), dans le format attendu par les deux moteurs.
export function stateFor(table, p, extra = {}) {
  const h = table.hand, ps = table.players, n = ps.length, me = ps.indexOf(p), btn = ps.findIndex((x) => x.id === table.buttonId);
  const order = (q) => (ps.indexOf(q) - btn - 1 + 2 * n) % n; // ordre de parole après le flop (le bouton parle en dernier)
  const opps = ps.filter((x) => x !== p && x.inHand && !x.folded);
  let behind = 0;
  if (h.street === 'preflop') { // joueurs qui parleront encore après lui sur ce premier tour
    const bbI = ps.findIndex((x) => x.id === h.bbId);
    for (let k = 1; k <= n; k++) { const q = ps[(me + k) % n]; if (me === bbI) break; if (q.inHand && !q.folded && !q.allIn) behind++; if ((me + k) % n === bbI) break; }
  }
  return {
    street: h.street, board: h.board, pot: table.pot(), currentBet: h.currentBet, minRaiseTo: h.currentBet + h.minRaise, bb: table.bb,
    dealt: ps.filter((x) => x.inHand).length, behind, inPosition: opps.every((o) => order(o) < order(p)),
    hero: { name: p.name, cards: p.cards, stack: p.stack, roundBet: p.roundBet, actions: h.actions.filter((a) => a.pid === p.id) },
    opponents: opps.map((o) => ({ name: o.name, stack: o.stack, roundBet: o.roundBet, allIn: o.allIn, actions: h.actions.filter((a) => a.pid === o.id) })),
    ...extra,
  };
}
