// Suit la partie image après image : déduit les actions de chaque pseudo, leur temps de réflexion,
// et enregistre chaque main terminée dans les profils.
import { parseCard } from '../engine/cards.js';

const cards = (arr) => (arr || []).map(parseCard).filter(Boolean);
const keyOf = (r) => cards(r.hero_cards).map((c) => c.r * 4 + c.s).sort().join('-');

export class Tracker {
  constructor(profiles, heroName) { this.profiles = profiles; this.heroName = heroName; this.hand = null; }

  update(r, now = Date.now()) {
    if (!r.table_visible) return null;
    const hero = r.players.find((p) => p.is_hero) || r.players.find((p) => p.name.toLowerCase() === this.heroName.toLowerCase());
    const heroName = hero?.name || this.heroName;
    const board = cards(r.board);
    const hk = r.hand_label || keyOf(r);
    // Nouvelle main ?
    if (!this.hand || (hk && hk !== this.hand.key) || board.length < this.hand.board.length) {
      this.finish();
      this.hand = { key: hk, board: [], street: 'preflop', actions: [], sawFlop: [], players: {}, showdown: {}, startStacks: {} };
    }
    const h = this.hand;
    const street = board.length === 0 ? 'preflop' : board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river';
    if (street !== h.street) { // nouveau tour d'enchères : les mises repartent de 0
      for (const p of Object.values(h.players)) { p.bet = 0; p.acted = false; }
      if (street === 'flop') h.sawFlop = r.players.filter((p) => p.status === 'active' || p.status === 'allin').map((p) => p.name);
      h.street = street;
    }
    h.board = board; h.heroName = heroName;
    const maxBefore = Math.max(0, ...Object.values(h.players).map((p) => p.bet || 0));
    for (const p of r.players) {
      const isNew = !h.players[p.name];
      const prev = h.players[p.name] || (h.players[p.name] = { bet: p.bet || 0, status: p.status, toActSince: null, acted: false });
      if (h.startStacks[p.name] == null && p.stack != null) h.startStacks[p.name] = (p.stack || 0) + (p.bet || 0);
      const bet = p.bet ?? prev.bet;
      let action = null;
      if (isNew) action = null; // premier passage : blindes déjà posées, pas une action
      else if (p.status === 'folded' && prev.status !== 'folded') action = 'fold';
      else if (p.status === 'allin' && prev.status !== 'allin') action = 'allin';
      else if (bet > prev.bet) action = bet > maxBefore ? (maxBefore === 0 ? 'bet' : 'raise') : 'call';
      else if (prev.toActSince != null && !p.to_act && p.status === 'active') action = 'check';
      if (action === 'allin') action = bet > maxBefore ? (maxBefore === 0 ? 'bet' : 'raise') : 'call';
      if (action) {
        const timeMs = prev.toActSince != null ? now - prev.toActSince : null;
        h.actions.push({ name: p.name, street, action, toCall: Math.max(0, maxBefore - prev.bet), timeMs });
        prev.toActSince = null;
      }
      if (p.to_act && prev.toActSince == null) prev.toActSince = now;
      if (!p.to_act && !action) prev.toActSince = null;
      Object.assign(prev, { bet, status: p.status, stack: p.stack });
      if (p.shown_cards?.length === 2) h.showdown[p.name] = cards(p.shown_cards);
    }
    if (!hero || !r.hero_to_act) return null;
    const heroCards = cards(r.hero_cards);
    if (heroCards.length !== 2) return null;
    const bets = r.players.map((p) => p.bet || 0);
    const currentBet = r.to_call != null ? (hero.bet || 0) + r.to_call : Math.max(0, ...bets);
    let pot = r.pot || 0; const sum = bets.reduce((a, b) => a + b, 0); if (pot < sum) pot += sum;
    const opponents = r.players.filter((p) => !p.is_hero && (p.status === 'active' || p.status === 'allin'))
      .map((p) => ({ name: p.name, stack: p.stack || 0, roundBet: p.bet || 0, actions: h.actions.filter((a) => a.name === p.name) }));
    if (!opponents.length) return null;
    return { street, board, pot, currentBet, bb: r.big_blind || 10,
      hero: { name: heroName, cards: heroCards, stack: hero.stack || 0, roundBet: hero.bet || 0 }, opponents };
  }

  finish() {
    const h = this.hand; if (!h || !Object.keys(h.players).length) return;
    const showdown = Object.entries(h.showdown).map(([name, c]) => ({ name, cards: c }));
    const players = Object.entries(h.players).map(([name, p]) => ({ name, delta: p.stack != null && h.startStacks[name] != null ? p.stack - h.startStacks[name] : 0 }));
    const winners = players.filter((p) => p.delta > 0).map((p) => p.name);
    this.profiles.recordHand({ players, actions: h.actions, sawFlop: h.sawFlop, board: h.board, showdown, winners });
    this.hand = null;
  }
}
