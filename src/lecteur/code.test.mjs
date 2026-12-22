import { Table } from '../table/game.js'; import { botDecide } from '../table/bots.js'; import { stateFor } from '../brain/state.js'; import { encode, decode } from './code.js';
const t = new Table({ sb: 5, bb: 10, startStack: 400 }); ['Zoé', 'roc', 'requin', 'station', 'fou'].forEach((s) => t.addPlayer({ name: s, style: s === 'Zoé' ? 'solide' : s }));
let sum = null; t.onHandEnd = (s) => { sum = s; }; let n = 0, max = 0;
const clean = (s) => JSON.stringify(s, (k, v) => (k === 'timeMs' ? Math.round((v || 0) / 100) * 100 : k === 'pid' || k === 'pot' && typeof v !== 'number' ? undefined : v));
const acts = (l) => l.map(({ name, street, action, amount, toCall, timeMs, allIn }) => [name, street, action, amount, toCall, Math.round(timeMs / 100), !!allIn]);
const norm = (s) => JSON.stringify([s.street, s.board, s.pot, s.currentBet, s.minRaiseTo, s.bb, s.dealt, s.behind, s.inPosition, s.hero.name, s.hero.cards, s.hero.stack, s.hero.roundBet, acts(s.hero.actions), s.opponents.map((o) => [o.name, o.stack, o.roundBet, o.allIn, acts(o.actions)])]);
for (let i = 0; i < 1500; i++) { for (const p of t.players) if (!p.stack || i % 40 === 0) p.stack = 400; t.startHand(); const me = t.players[0];
  while (!t.hand.ended) { const p = t.toAct(), txt = encode(t, me), x = decode(txt); max = Math.max(max, txt.length); n++;
    if (/[^\x20-\x7e]/.test(txt)) throw new Error('caractère interdit'); if (x.myTurn !== (p === me)) throw new Error('tour');
    if (me.inHand && !me.folded && norm(stateFor(x.table, x.me)) !== norm(stateFor(t, me))) throw new Error('état différent');
    const d = botDecide(t, p, 0); if (t.act(p.id, d.action, d.amount)) t.act(p.id, 'call'); }
  const x = decode(encode(t, me)); if (JSON.stringify([x.summary.players, x.summary.sawFlop, x.summary.showdown, x.summary.winners, acts(x.summary.actions)]) !== JSON.stringify([sum.players, sum.sawFlop, sum.showdown, sum.winners, acts(sum.actions)])) throw new Error('fin de main différente'); }
if (decode('https://exemple.fr') !== null || decode('{"a":1}') !== null) throw new Error('code étranger accepté');
console.log('code de la table : OK', n, 'situations identiques, longueur max', max);
