import { Table } from './game.js';
import { botDecide, STYLES } from './bots.js';
import { Profiles } from '../engine/profiles.js';
const prof = new Profiles();
let hands = 0;
const t = new Table({ onHandEnd: (s) => { prof.recordHand(s); hands++; } });
const styles = Object.keys(STYLES);
for (let i = 0; i < 6; i++) t.addPlayer({ name: 'B' + i, isBot: true, style: styles[i % 4] });
const TOTAL = 6000;
for (let n = 0; n < 1500; n++) {
  for (const p of t.players) if (p.stack === 0) p.stack = 1000;
  const total = t.players.reduce((s, p) => s + p.stack, 0);
  if (t.startHand()) throw new Error('start');
  let guard = 0;
  while (!t.hand.ended) {
    const p = t.toAct(); const d = botDecide(t, p, 0);
    const e = t.act(p.id, d.action, d.amount);
    if (e) { const e2 = t.act(p.id, 'call'); if (e2) throw new Error(e + ' / ' + e2); }
    if (++guard > 200) throw new Error('loop');
  }
  const after = t.players.reduce((s, p) => s + p.stack, 0);
  if (after !== total) throw new Error(`chips ${total} -> ${after} hand ${n}`);
}
console.log('hands', hands, 'OK chips conserved');
for (const d of prof.all()) console.log(d.name, d.style.label, 'vpip', d.vpip.toFixed(2), 'af', d.af?.toFixed(1), 'fold', d.foldToBet?.toFixed(2), 'bluff', d.bluffRate?.toFixed(2), 'tell:', d.tell);
