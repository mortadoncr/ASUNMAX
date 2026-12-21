// Profils par pseudo : statistiques de jeu + "tells" de timing. Persistés (localStorage).
import { strengthVsRandom } from './montecarlo.js';
const blank = (name) => ({ name, hands: 0, vpip: 0, pfr: 0, postAgg: 0, postCall: 0, postCheck: 0, facedBet: 0, foldVsBet: 0,
  sawFlop: 0, wtsd: 0, wsd: 0, shownAgg: 0, shownBluff: 0, strongTimes: [], weakTimes: [], times: {}, net: 0 });
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const rate = (a, b, prior, w) => (a + prior * w) / (b + w);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

export class Profiles {
  constructor(storageKey = 'poker-ia-profiles') {
    this.key = storageKey;
    try { this.data = JSON.parse(globalThis.localStorage?.getItem(storageKey) || '{}'); } catch { this.data = {}; }
  }
  save() { try { globalThis.localStorage?.setItem(this.key, JSON.stringify(this.data)); } catch {} }
  reset() { this.data = {}; this.save(); }
  get(name) { const k = name.toLowerCase(); return (this.data[k] ||= blank(name)); }

  // summary: { players:[{name, delta}], actions:[{name, street, action, toCall, timeMs}], sawFlop:[name],
  //            showdown:[{name, cards}], board:[card], winners:[name] }
  recordHand(s) {
    for (const pl of s.players) {
      const p = this.get(pl.name); p.hands++; p.net += pl.delta || 0;
      const acts = s.actions.filter((a) => a.name === pl.name);
      const pre = acts.filter((a) => a.street === 'preflop');
      if (pre.some((a) => a.action === 'raise' || a.action === 'call')) p.vpip++;
      if (pre.some((a) => a.action === 'raise')) p.pfr++;
      for (const a of acts) {
        if (a.timeMs != null) { const t = (p.times[a.action] ||= { n: 0, sum: 0 }); t.n++; t.sum += a.timeMs; }
        if (a.street === 'preflop') continue;
        if (a.action === 'bet' || a.action === 'raise') p.postAgg++;
        else if (a.action === 'call') p.postCall++;
        else if (a.action === 'check') p.postCheck++;
        if (a.toCall > 0) { p.facedBet++; if (a.action === 'fold') p.foldVsBet++; }
      }
      if (s.sawFlop?.includes(pl.name)) p.sawFlop++;
      const sd = s.showdown?.find((x) => x.name === pl.name);
      if (sd && sd.cards?.length === 2 && s.board?.length === 5) {
        p.wtsd++; if (s.winners?.includes(pl.name)) p.wsd++;
        const eq = strengthVsRandom(sd.cards, s.board);
        for (const a of acts.filter((a) => a.street !== 'preflop' && (a.action === 'bet' || a.action === 'raise'))) {
          p.shownAgg++;
          if (eq < 0.5) { p.shownBluff++; if (a.timeMs != null) p.weakTimes.push(a.timeMs); }
          else if (eq >= 0.75 && a.timeMs != null) p.strongTimes.push(a.timeMs);
        }
        p.weakTimes = p.weakTimes.slice(-30); p.strongTimes = p.strongTimes.slice(-30);
      }
    }
    this.save();
  }

  derived(name) {
    const p = this.get(name), h = p.hands;
    const af = p.postCall ? p.postAgg / p.postCall : p.postAgg ? p.postAgg : null;
    const allT = Object.values(p.times).reduce((o, t) => ({ n: o.n + t.n, sum: o.sum + t.sum }), { n: 0, sum: 0 });
    const strongAvg = mean(p.strongTimes), weakAvg = mean(p.weakTimes);
    let tell = null;
    if (p.strongTimes.length >= 3 && p.weakTimes.length >= 2 && Math.abs(strongAvg - weakAvg) > 1000) {
      tell = weakAvg < strongAvg ? 'bluffe vite, réfléchit longtemps avec une grosse main' : 'réfléchit longtemps quand il bluffe, mise vite avec une grosse main';
    }
    const d = {
      name: p.name, hands: h,
      vpip: h ? p.vpip / h : null, pfr: h ? p.pfr / h : null, af,
      foldToBet: p.facedBet ? p.foldVsBet / p.facedBet : null,
      wtsd: p.sawFlop ? p.wtsd / p.sawFlop : null,
      bluffRate: p.shownAgg ? p.shownBluff / p.shownAgg : null,
      avgTime: allT.n ? allT.sum / allT.n : null, strongAvg, weakAvg, tell, net: p.net,
      // estimations lissées (priors) pour les petites tailles d'échantillon
      vpipEst: clamp(rate(p.vpip, h, 0.3, 8), 0.05, 1), pfrEst: clamp(rate(p.pfr, h, 0.15, 8), 0.03, 0.6),
      foldEst: rate(p.foldVsBet, p.facedBet, 0.45, 5), bluffEst: rate(p.shownBluff, p.shownAgg, 0.3, 4),
    };
    d.style = styleOf(d);
    return d;
  }
  all() { return Object.values(this.data).map((p) => this.derived(p.name)); }
}

export function styleOf(d) {
  if (d.hands < 8) return { label: 'Inconnu', hint: `peu de données (${d.hands} mains)` };
  const loose = d.vpip > 0.35, tight = d.vpip < 0.2, aggr = (d.af ?? 1) >= 2, passive = (d.af ?? 1) < 1;
  if (d.vpip > 0.5 && (d.af ?? 0) >= 3) return { label: 'Maniaque', hint: 'joue tout et relance tout : paye-le plus large, ne bluffe pas' };
  if (loose && passive) return { label: 'Calling station', hint: 'paye tout : mise fort avec tes bonnes mains, ne bluffe jamais' };
  if (loose && aggr) return { label: 'LAG (large-agressif)', hint: 'met la pression : attends une main et laisse-le bluffer' };
  if (tight && passive) return { label: 'Roc (serré-passif)', hint: 'quand il mise, il a du lourd : couche-toi sans regret' };
  if (tight) return { label: 'TAG (serré-agressif)', hint: 'joueur solide : respecte ses relances, vole-lui les blindes' };
  return { label: 'Régulier', hint: 'profil équilibré' };
}
