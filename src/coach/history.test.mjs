import { Profiles } from '../engine/profiles.js';
import { HistoryBook, summarize } from './history.js';
globalThis.localStorage = { s: {}, getItem(k) { return this.s[k] ?? null; }, setItem(k, v) { this.s[k] = v; } };
const hs = [{ id: '5330679048609726465-6-1797936505', b: ['Jh', 'Th', '7s'], l: [
  { s: 'p', n: 'Titou_57', a: 'sb', x: 0.5, c: [] }, { s: 'p', n: 'Proute unmax', a: 'bb', x: 1, c: [] },
  { s: 'p', n: 'steveasian', a: 'fold', x: null, c: [] }, { s: 'p', n: 'Titou_57', a: 'call', x: 1, c: [] }, { s: 'p', n: 'Proute unmax', a: 'check', x: null, c: [] },
  { s: 'f', n: 'Titou_57', a: 'bet', x: 8.6, c: [] }, { s: 'f', n: 'Proute unmax', a: 'fold', x: null, c: [] },
  { s: 'd', n: 'Titou_57', a: 'muck', x: null, c: [] }, { s: 'd', n: 'Titou_57', a: 'win', x: 10.6, c: [] }] },
  { id: '5330679048609726465-7-1797936517', b: [], l: [{ s: 'p', n: 'Proute unmax', a: 'sb', x: 0.5, c: [] }, { s: 'p', n: 'Titou_57', a: 'call', x: 1, c: [] }] }];
const p = new Profiles('t'), hb = new HistoryBook(p);
console.log('1er passage', hb.ingest(hs));
console.log('2e passage (doublon)', hb.ingest(hs));
const d = p.derived('Titou_57');
console.log('Titou', { hands: d.ownHands, vpip: d.vpip, pfr: d.pfr, af: d.af, net: d.net, log: JSON.stringify(d.log[0].acts) });
console.log('Proute', { foldToBet: p.derived('Proute unmax').foldToBet, net: p.derived('Proute unmax').net });
