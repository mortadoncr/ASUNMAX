// Arène : mesure un moteur en BB / 100 mains. Chaque donne est rejouée à toutes les places avec les mêmes cartes.
// node src/brain/arena.mjs [secondes] [graine]    (utilise 3 cœurs)
import { fork } from 'node:child_process';
import { Table } from '../table/game.js'; import { botDecide } from '../table/bots.js';
import { Profiles } from '../engine/profiles.js'; import { advise } from '../engine/advisor.js';
import { DECK } from '../engine/cards.js'; import { think } from './brain.js'; import { stateFor } from './state.js';
const prng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const SCENES = {
  'duel : nouveau contre ancien, 40 BB': { a: 'new', field: ['old'], bb: 40 },
  'duel : nouveau contre ancien, 10 BB': { a: 'new', field: ['old'], bb: 10 },
  'duel : nouveau contre solide, 40 BB': { a: 'new', field: ['solide'], bb: 40 },
  'duel : ancien contre solide, 40 BB': { a: 'old', field: ['solide'], bb: 40 },
  'piège, toujours tapis : nouveau': { a: 'new', field: ['jam'], bb: 40 },
  'piège, paye toujours : nouveau': { a: 'new', field: ['caller'], bb: 40 },
  'table de 5 (bots) : nouveau': { a: 'new', field: ['roc', 'requin', 'station', 'fou'], bb: 40 },
  'table de 5 (bots) : ancien': { a: 'old', field: ['roc', 'requin', 'station', 'fou'], bb: 40 },
  'table de 4 solides : nouveau': { a: 'new', field: ['solide', 'solide', 'requin', 'solide'], bb: 40 },
  'table de 4 solides : ancien': { a: 'old', field: ['solide', 'solide', 'requin', 'solide'], bb: 40 },
};
function play(scene, secs, seed) {
  const names = [scene.a, ...scene.field], n = names.length, prof = names.map(() => { const p = new Profiles(null); p.save = () => {}; return p; });
  const samples = [], end = Date.now() + secs * 1000; let deal = 0, err = 0; const real = Math.random;
  while (Date.now() < end) {
    const rnd = prng(seed + deal * 7919), ids = DECK.slice(); for (let i = 51; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; [ids[i], ids[j]] = [ids[j], ids[i]]; }
    let sum = 0;
    for (let rot = 0; rot < n; rot++) {
      Math.random = prng(seed + deal * 7919 + rot + 1);
      const t = new Table({ sb: 5, bb: 10, startStack: 10 * scene.bb }); t.nextDeck = () => ids.slice();
      const who = []; for (let k = 0; k < n; k++) { const i = (k + rot) % n; who.push(i); t.addPlayer({ name: `${names[i]}${i}`, style: names[i] }); }
      t.onHandEnd = (s) => { for (const a of s.actions) a.timeMs = null; if (names.includes('new')) prof[names.indexOf('new')].recordHand(s); if (names.includes('old')) prof[names.indexOf('old')].recordHand(s); };
      t.startHand(); let g = 0;
      while (!t.hand.ended && g++ < 200) {
        const p = t.toAct(), i = who[t.players.indexOf(p)], nm = names[i]; for (const a of t.hand.actions) a.timeMs = null;
        const d = nm === 'new' ? think(stateFor(t, p), prof[i], { iters: 1200 }) : nm === 'old' ? advise(stateFor(t, p), prof[i], { iters: 1800 }) : nm === 'jam' ? { action: 'allin' } : nm === 'caller' ? { action: 'call' } : botDecide(t, p, 0);
        const e = t.act(p.id, d.action, d.amount); if (e) { if (nm === 'new') err++; t.act(p.id, 'call'); }
      }
      const h = t.players[who.indexOf(0)]; sum += (h.stack - 10 * scene.bb) / 10;
    }
    samples.push(sum / n); deal++;
  }
  Math.random = real; return { samples, err, hands: deal * n };
}
if (process.argv[2] === 'w') process.on('message', ({ key, secs, seed }) => { process.send({ key, ...play(SCENES[key], secs, seed) }, () => process.exit(0)); });
else {
  const secs = +process.argv[2] || 50, seed = +process.argv[3] || 1, only = process.argv[4], jobs = [];
  const keys = Object.keys(SCENES).filter((k) => !only || new RegExp(only).test(k)), CORES = 3, per = (secs * CORES) / (keys.length * 3);
  for (const k of keys) for (let r = 0; r < 3; r++) jobs.push({ key: k, secs: per, seed: seed * 1e6 + r * 3e8 });
  const out = {}; const next = () => { const j = jobs.shift(); if (!j) return null; return new Promise((ok, ko) => { const c = fork(new URL(import.meta.url), ['w']); c.on('message', (m) => { const o = (out[m.key] ||= { s: [], err: 0, hands: 0 }); o.s.push(...m.samples); o.err += m.err; o.hands += m.hands; }); c.on('exit', (code) => (code ? ko(new Error('arène ' + code)) : ok())); c.send(j); }).then(next); };
  await Promise.all(Array.from({ length: CORES }, next));
  for (const k of keys) { const { s, err, hands } = out[k], m = s.reduce((x, y) => x + y, 0) / s.length, sd = Math.sqrt(s.reduce((x, y) => x + (y - m) ** 2, 0) / (s.length - 1)); console.log(`${k.padEnd(38)} ${(m * 100).toFixed(0).padStart(5)} BB/100  ± ${(1.96 * sd / Math.sqrt(s.length) * 100).toFixed(0).padStart(3)}  (${hands} mains${err ? `, ${err} coups refusés` : ''})`); }
}
