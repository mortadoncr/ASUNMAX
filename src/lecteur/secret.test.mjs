// Le code affiché ne dépend jamais des cartes cachées : on les change toutes, le code doit rester identique.
import { Table } from '../table/game.js'; import { botDecide } from '../table/bots.js'; import { encode } from './code.js';
const t = new Table({ sb: 5, bb: 10, startStack: 400 }); ['Moi', 'roc', 'requin', 'station', 'fou'].forEach((s) => t.addPlayer({ name: s, style: s === 'Moi' ? 'solide' : s }));
let n = 0, ex = '';
for (let i = 0; i < 1500; i++) { for (const p of t.players) if (!p.stack || i % 40 === 0) p.stack = 400; t.startHand(); const me = t.players[0];
  while (!t.hand.ended) { const a = encode(t, me), keep = t.players.map((p) => p.cards);
    t.players.forEach((p, k) => { if (p !== me) p.cards = [{ r: 2 + (k + n) % 13, s: n % 4 }, { r: 2 + (k + n + 5) % 13, s: (n + 1) % 4 }]; });
    const b = encode(t, me); t.players.forEach((p, k) => { p.cards = keep[k]; }); if (a !== b) throw new Error('le code dépend des cartes cachées'); n++; if (n === 7) ex = a;
    const p = t.toAct(), d = botDecide(t, p, 0); if (t.act(p.id, d.action, d.amount)) t.act(p.id, 'call'); } }
console.log('cartes cachées : OK, absentes du code dans', n, 'situations'); if (process.argv[2]) console.log(ex);
