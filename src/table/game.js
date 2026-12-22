// Moteur de Texas Hold'em No-Limit (table locale : toi contre des bots).
import { newDeck, shuffle } from '../engine/cards.js';
import { evaluate, describe } from '../engine/evaluator.js';

let NEXT_ID = 1;
export class Table {
  constructor({ sb = 5, bb = 10, startStack = 1000, onChange = () => {}, onHandEnd = () => {} } = {}) {
    Object.assign(this, { sb, bb, startStack, onChange, onHandEnd });
    this.players = []; this.buttonId = null; this.hand = null; this.handNo = 0; this.log = [];
  }
  addPlayer({ name, isBot = false, style = null }) {
    const p = { id: NEXT_ID++, name, stack: this.startStack, isBot, style, inHand: false, cards: [], folded: false, allIn: false, roundBet: 0, totalBet: 0, acted: false };
    this.players.push(p); return p;
  }
  get(id) { return this.players.find((p) => p.id === id); }
  pot() { return this.players.reduce((s, p) => s + (p.inHand ? p.totalBet : 0), 0); }
  fmt(x) { return String(x); } // remplaçable par l'affichage (jetons ou BB)
  say(t) { this.log.push(t); if (this.log.length > 200) this.log.shift(); }
  canAct(p) { return p.inHand && !p.folded && !p.allIn; }
  nextIdx(i, pred) { const n = this.players.length; for (let k = 1; k <= n; k++) { const j = (((i + k) % n) + n) % n; if (pred(this.players[j])) return j; } return -1; }
  put(p, amt) { amt = Math.min(amt, p.stack); p.stack -= amt; p.roundBet += amt; p.totalBet += amt; if (p.stack === 0) p.allIn = true; return amt; }
  toAct() { return this.hand && !this.hand.ended ? this.players[this.hand.toActIdx] : null; }

  startHand() {
    if (this.hand && !this.hand.ended) return 'Main en cours';
    const elig = this.players.filter((p) => p.stack > 0);
    if (elig.length < 2) return 'Il faut au moins 2 joueurs avec des jetons';
    for (const p of this.players) Object.assign(p, { inHand: p.stack > 0, cards: [], folded: false, allIn: false, roundBet: 0, totalBet: 0, acted: false });
    let b = this.players.findIndex((p) => p.id === this.buttonId);
    b = this.nextIdx(b < 0 ? this.players.length - 1 : b, (p) => p.inHand);
    this.buttonId = this.players[b].id;
    const inH = (p) => p.inHand;
    const sbIdx = elig.length === 2 ? b : this.nextIdx(b, inH), bbIdx = this.nextIdx(sbIdx, inH);
    const deck = this.nextDeck ? this.nextDeck() : shuffle(newDeck()); // nextDeck : cartes imposées par l'arène
    for (let k = 0; k < 2; k++) for (const p of this.players) if (p.inHand) p.cards.push(deck.pop());
    this.hand = { deck, board: [], street: 'preflop', currentBet: 0, minRaise: this.bb, toActIdx: -1, actions: [], sawFlop: [], ended: false, result: null,
      number: ++this.handNo, sbId: this.players[sbIdx].id, bbId: this.players[bbIdx].id, turnStart: 0, startStacks: Object.fromEntries(this.players.map((p) => [p.id, p.stack])) };
    this.say(`— Main n°${this.handNo} —`);
    this.put(this.players[sbIdx], this.sb); this.put(this.players[bbIdx], this.bb);
    this.hand.currentBet = Math.max(...this.players.map((p) => p.roundBet));
    this.continueRound(bbIdx);
    return null;
  }

  continueRound(fromIdx) {
    const h = this.hand, live = this.players.filter((p) => p.inHand && !p.folded);
    if (live.length === 1) return this.finishUncontested(live[0]);
    const actors = live.filter((p) => !p.allIn), maxBet = Math.max(...live.map((p) => p.roundBet));
    const done = actors.length === 0 || (actors.length === 1 && actors[0].roundBet >= maxBet) || actors.every((p) => p.acted && p.roundBet === h.currentBet);
    if (done) return this.nextStreet();
    h.toActIdx = this.nextIdx(fromIdx, (p) => this.canAct(p) && (!p.acted || p.roundBet < h.currentBet));
    h.turnStart = Date.now();
    this.onChange();
  }

  nextStreet() {
    const h = this.hand;
    for (const p of this.players) { p.roundBet = 0; p.acted = false; }
    h.currentBet = 0; h.minRaise = this.bb;
    if (h.street === 'preflop') { h.board.push(h.deck.pop(), h.deck.pop(), h.deck.pop()); h.street = 'flop'; h.sawFlop = this.players.filter((p) => p.inHand && !p.folded).map((p) => p.name); }
    else if (h.street === 'flop') { h.board.push(h.deck.pop()); h.street = 'turn'; }
    else if (h.street === 'turn') { h.board.push(h.deck.pop()); h.street = 'river'; }
    else return this.showdown();
    const actors = this.players.filter((p) => this.canAct(p));
    if (actors.length <= 1) return this.nextStreet();
    this.continueRound(this.players.findIndex((p) => p.id === this.buttonId));
  }

  act(pid, action, amount) {
    const h = this.hand; if (!h || h.ended) return 'Pas de main en cours';
    const p = this.players[h.toActIdx]; if (!p || p.id !== pid) return "Ce n'est pas ton tour";
    const toCall = h.currentBet - p.roundBet, pot = this.pot();
    const rec = { pid, name: p.name, street: h.street, action, amount: 0, toCall, pot, timeMs: Date.now() - h.turnStart };
    if (action === 'check' && toCall > 0) action = 'call';
    if (action === 'call' && toCall <= 0) action = 'check';
    if (action === 'fold') { p.folded = true; this.say(`${p.name} se couche`); }
    else if (action === 'check') this.say(`${p.name} checke`);
    else if (action === 'call') { rec.amount = this.put(p, toCall); this.say(`${p.name} suit ${this.fmt(rec.amount)}${p.allIn ? ' (tapis)' : ''}`); }
    else if (action === 'raise' || action === 'bet' || action === 'allin') {
      const maxT = p.roundBet + p.stack, minT = h.currentBet + h.minRaise;
      let target = action === 'allin' ? maxT : Math.floor(Number(amount) || 0);
      target = Math.min(target, maxT);
      if (target <= h.currentBet) { rec.amount = this.put(p, toCall); action = 'call'; this.say(`${p.name} suit ${this.fmt(rec.amount)}${p.allIn ? ' (tapis)' : ''}`); }
      else {
        if (target < minT && target < maxT) return `Relance minimum : ${minT}`;
        const isBet = h.currentBet === 0;
        const by = target - h.currentBet;
        this.put(p, target - p.roundBet);
        if (by >= h.minRaise) h.minRaise = by;
        h.currentBet = target;
        for (const o of this.players) if (o !== p && this.canAct(o)) o.acted = false;
        action = isBet ? 'bet' : 'raise'; rec.amount = target;
        this.say(`${p.name} ${isBet ? 'mise' : 'relance à'} ${this.fmt(target)}${p.allIn ? ' (tapis)' : ''}`);
      }
    } else return 'Action inconnue';
    rec.action = action; rec.allIn = p.allIn;
    p.acted = true; h.actions.push(rec);
    this.continueRound(h.toActIdx);
    return null;
  }

  finishUncontested(w) {
    const pot = this.pot(); w.stack += pot;
    this.say(`${w.name} remporte ${this.fmt(pot)}`);
    this.hand.result = { winners: [{ id: w.id, name: w.name, amount: pot }], shown: [] };
    this.endHand();
  }

  showdown() {
    const h = this.hand, live = this.players.filter((p) => p.inHand && !p.folded);
    for (const p of live) p.score = evaluate([...p.cards, ...h.board]);
    const inHand = this.players.filter((p) => p.inHand);
    const levels = [...new Set(inHand.map((p) => p.totalBet).filter((c) => c > 0))].sort((a, b) => a - b);
    const won = new Map(); let prev = 0;
    for (const lvl of levels) {
      const amount = inHand.reduce((s, p) => s + Math.max(0, Math.min(p.totalBet, lvl) - prev), 0);
      let elig = live.filter((p) => p.totalBet >= lvl); if (!elig.length) elig = live;
      const best = Math.max(...elig.map((p) => p.score)), ws = elig.filter((p) => p.score === best);
      const share = Math.floor(amount / ws.length);
      ws.forEach((w, i) => won.set(w.id, (won.get(w.id) || 0) + share + (i === 0 ? amount - share * ws.length : 0)));
      prev = lvl;
    }
    const winners = [];
    for (const [id, amt] of won) { const p = this.get(id); p.stack += amt; if (amt > 0) winners.push({ id, name: p.name, amount: amt, hand: describe(p.score) }); }
    const shown = live.map((p) => ({ id: p.id, name: p.name, cards: p.cards, hand: describe(p.score) }));
    for (const s of shown) this.say(`${s.name} montre ${s.hand}`);
    for (const w of winners) this.say(`🏆 ${w.name} gagne ${this.fmt(w.amount)} (${w.hand})`);
    h.result = { winners, shown };
    this.endHand();
  }

  endHand() {
    const h = this.hand; h.ended = true; h.toActIdx = -1;
    this.onHandEnd({
      players: this.players.filter((p) => p.inHand).map((p) => ({ name: p.name, delta: p.stack - h.startStacks[p.id] })),
      actions: h.actions, sawFlop: h.sawFlop, board: h.board,
      showdown: h.result.shown.map((s) => ({ name: s.name, cards: s.cards })), winners: h.result.winners.map((w) => w.name),
    });
    this.onChange();
  }
}
