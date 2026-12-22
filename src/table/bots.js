// Bots avec des personnalités ET des "tells" de timing volontaires, pour que l'IA puisse les détecter.
import { simulate } from '../engine/montecarlo.js';
import { percentile } from '../engine/preflop.js';
import { cid } from '../engine/cards.js';

export const STYLES = {
  roc:     { label: 'Roc',            vpip: 0.15, pfr: 0.08, agg: 0.5, bluff: 0.04, slack: -0.02, tell: { strong: [4500, 6500], weak: [1200, 2200] } },
  requin:  { label: 'Requin (LAG)',   vpip: 0.38, pfr: 0.25, agg: 0.8, bluff: 0.30, slack: 0.03,  tell: null },
  station: { label: 'Calling station',vpip: 0.60, pfr: 0.05, agg: 0.15, bluff: 0.03, slack: 0.15, tell: null },
  solide:  { label: 'Solide (TAG)',   vpip: 0.23, pfr: 0.18, agg: 0.75, bluff: 0.15, slack: -0.03, tell: null },
  fou:     { label: 'Maniaque',       vpip: 0.75, pfr: 0.50, agg: 0.9, bluff: 0.50, slack: 0.08,  tell: { strong: [3800, 5200], weak: [600, 1300] } },
};
export const BOT_NAMES = { roc: 'Rocco', requin: 'Sharky', solide: 'Victor', station: 'Gaston', fou: 'Zinzin' };
const rnd = ([a, b]) => a + Math.random() * (b - a);

export function botDecide(table, p, speed = 1) {
  const st = STYLES[p.style] || STYLES.requin, h = table.hand;
  const live = table.players.filter((o) => o.inHand && !o.folded && o !== p);
  const toCall = h.currentBet - p.roundBet, pot = table.pot();
  const minTo = h.currentBet + h.minRaise, maxTo = p.roundBet + p.stack;
  const clampTo = (x) => Math.max(Math.min(minTo, maxTo), Math.min(maxTo, Math.round(x)));
  let action = 'check', amount = 0, strong = false, bluffing = false;
  if (h.street === 'preflop') {
    const pc = percentile(cid(p.cards[0]), cid(p.cards[1]));
    strong = pc < 0.1;
    if (pc < st.pfr && Math.random() < 0.85) { action = 'raise'; amount = clampTo(Math.max(3 * table.bb, h.currentBet * 3)); }
    else if (pc < st.vpip) action = toCall > 0 ? 'call' : 'check';
    else if (toCall > 0) action = 'fold';
    if (action === 'call' && toCall > p.stack * 0.35 && pc > st.pfr) action = 'fold';
  } else {
    const eq = simulate({ hero: p.cards, board: h.board, opps: live.map(() => ({ pct: 1 })), iters: 350 });
    const fair = 1 / (live.length + 1); strong = eq > fair + 0.3;
    const odds = toCall > 0 ? toCall / (pot + toCall) : 0;
    if (toCall === 0) {
      if (eq > fair + 0.18 && Math.random() < st.agg) { action = 'bet'; amount = clampTo(pot * (0.5 + Math.random() * 0.3)); }
      else if (Math.random() < st.bluff) { action = 'bet'; amount = clampTo(pot * 0.5); bluffing = true; }
    } else {
      if (strong && Math.random() < st.agg) { action = 'raise'; amount = clampTo(h.currentBet * 2.5 + pot * 0.3); }
      else if (eq > odds - st.slack) action = 'call';
      else if (Math.random() < st.bluff * 0.3) { action = 'raise'; amount = clampTo(h.currentBet * 2.5); bluffing = true; }
      else action = 'fold';
    }
  }
  let delay;
  if (st.tell && (action === 'bet' || action === 'raise')) delay = rnd(bluffing ? st.tell.weak : strong ? st.tell.strong : [2000, 3500]);
  else delay = rnd([900, 3200]);
  return { action, amount, delay: delay * speed };
}
