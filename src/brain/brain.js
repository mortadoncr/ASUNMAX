// Nouveau moteur de NOTRE table : position, ranges qui se resserrent à chaque action, valeur espérée de chaque coup.
// Il n'est pas branché sur le coach caméra.
import { percentile, shortName } from '../engine/preflop.js';
import { cid } from '../engine/cards.js';
import { evaluate, describe } from '../engine/evaluator.js';
import { evalMasks, boardRank, NC, CA, CB } from './fast.js';
import { JAM, maxStack, share } from './nash.js';

const pct = (x) => `${Math.round(x * 100)} %`, sec = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const LABEL = { fold: 'SE COUCHER', check: 'CHECK (parole)', call: 'SUIVRE (call)', bet: 'MISER', raise: 'RELANCER', allin: 'TAPIS (all-in)' };
const isAgg = (a) => a.action === 'bet' || a.action === 'raise' || a.action === 'allin';
const LEN = { flop: 3, turn: 4, river: 5 };

// Range d'un adversaire : un poids par main possible, réduit à chaque action qu'il fait
function model(o, S, profiles) {
  const d = profiles.derived(o.name), w = new Float32Array(NC), pre = (o.actions || []).filter((a) => a.street === 'preflop');
  const raises = pre.filter(isAgg).length, called = pre.some((a) => a.action === 'call'), checked = pre.some((a) => a.action === 'check');
  let r = 1, why = 'n\'a pas encore choisi de jouer, range large';
  if (raises) {
    const facing = pre.find(isAgg).toCall > S.bb; r = d.pfrEst * (facing ? 0.5 : 1) * (raises > 1 ? 0.45 : 1); r = Math.max(0.02, r);
    if (o.allIn && S.short) r = Math.max(r, (d.pfrEst + share(JAM, 2, Math.min(15, S.short))) / 2);
    for (let i = 0; i < NC; i++) w[i] = i < r * NC ? 1 : i < r * 1.35 * NC ? 0.35 : 0.01;
    why = `a relancé avant le flop : environ le top ${pct(r)} des mains`;
  } else if (called) {
    r = Math.max(d.vpipEst, 0.08);
    for (let i = 0; i < NC; i++) w[i] = i < d.pfrEst * 0.7 * NC ? 0.35 : i < r * NC ? 1 : i < r * 1.25 * NC ? 0.3 : 0.01;
    why = `a payé avant le flop : environ le top ${pct(r)}, rarement les très grosses mains`;
  } else for (let i = 0; i < NC; i++) w[i] = checked && i < d.pfrEst * 0.7 * NC ? 0.3 : 1;
  let bluff = d.bluffEst, tell = null; const post = (o.actions || []).filter((a) => a.street !== 'preflop'), last = post.filter(isAgg).pop();
  if (last && last.street === S.street && last.timeMs != null && d.tell) {
    const ds = Math.abs(last.timeMs - d.strongAvg), dw = Math.abs(last.timeMs - d.weakAvg);
    if (dw < ds * 0.6) { bluff = Math.min(0.85, bluff * 1.6); tell = `${o.name} a misé en ${sec(last.timeMs)}, comme quand il bluffe (~${sec(d.weakAvg)}).`; }
    else if (ds < dw * 0.6) { bluff *= 0.5; tell = `${o.name} a misé en ${sec(last.timeMs)}, comme avec ses grosses mains (~${sec(d.strongAvg)}).`; }
  }
  let nAgg = 0;
  for (const a of post) {
    const rk = boardRank(S.ids.slice(0, LEN[a.street]));
    if (isAgg(a)) {
      nAgg++; const beta = clamp(bluff * (a.action === 'raise' && a.toCall > 0 ? 0.55 : 1) * (nAgg > 1 ? 0.8 : 1), 0.02, 0.8);
      let V = 0, W = 0;
      for (let i = 0; i < NC; i++) if (rk[i] >= 0) { if (rk[i] > 0.65) V += w[i] * (rk[i] > 0.8 ? 1 : 0.6); else W += w[i]; }
      const m = W ? Math.min(1, (beta / (1 - beta)) * V / W) : 0;
      for (let i = 0; i < NC; i++) w[i] *= rk[i] > 0.8 ? 1 : rk[i] > 0.65 ? 0.6 : m;
    } else if (a.action === 'call') { const t = clamp(d.foldEst, 0.1, 0.7); for (let i = 0; i < NC; i++) w[i] *= rk[i] < t ? 0.15 : rk[i] > 0.93 ? 0.6 : 1; }
    else if (a.action === 'check') { const k = clamp(1 - (d.af ?? 1) * 0.25, 0.3, 0.85); for (let i = 0; i < NC; i++) if (rk[i] > 0.75) w[i] *= k; }
  }
  return { o, d, w, r, why, tell, bluff, aggressive: raises > 0 || nAgg > 0 };
}

// Joue des milliers de fins de main ; garde pour chacune le résultat contre chaque adversaire et la force de sa main dans sa range
function runouts(hero, S, opps, iters) {
  const K = opps.length, res = new Uint8Array(iters * K), pos = new Float32Array(iters * K);
  const rk = S.ids.length >= 3 ? boardRank(S.ids) : null, dead = new Uint8Array(52); for (const x of [...hero, ...S.ids]) dead[x] = 1;
  const sets = opps.map((m) => {
    const list = []; for (let i = 0; i < NC; i++) if (m.w[i] > 0 && !dead[CA[i]] && !dead[CB[i]]) list.push(i);
    if (rk) list.sort((x, y) => rk[y] - rk[x]); // de la plus forte à la plus faible (avant le flop : déjà trié)
    const cum = new Float64Array(list.length); let s = 0; list.forEach((i, k) => { s += m.w[i]; cum[k] = s; }); return { list, cum, s };
  });
  const base = [0, 0, 0, 0]; for (const x of S.ids) base[x & 3] |= 1 << (x >> 2);
  const need = 5 - S.ids.length, used = new Uint8Array(52); let eq = 0, valid = 0;
  for (let t = 0; t < iters; t++) {
    used.set(dead); const hands = []; let ok = true;
    for (const { list, cum, s } of sets) {
      let k = -1;
      for (let q = 0; q < 40; q++) {
        const x = Math.random() * s; let lo = 0, hi = cum.length - 1; while (lo < hi) { const c = (lo + hi) >> 1; if (cum[c] < x) lo = c + 1; else hi = c; }
        if (!used[CA[list[lo]]] && !used[CB[list[lo]]]) { k = lo; break; }
      }
      if (k < 0) { ok = false; break; }
      used[CA[list[k]]] = used[CB[list[k]]] = 1; pos[valid * K + hands.length] = cum[k] / s; hands.push(list[k]);
    }
    if (!ok) continue;
    const m = base.slice(); for (let k = 0; k < need; k++) { let x; do x = (Math.random() * 52) | 0; while (used[x]); used[x] = 1; m[x & 3] |= 1 << (x >> 2); }
    const ev = (a, b) => { const z = m.slice(); z[a & 3] |= 1 << (a >> 2); z[b & 3] |= 1 << (b >> 2); return evalMasks(z[0], z[1], z[2], z[3]); };
    const me = ev(hero[0], hero[1]); let worst = 0, ties = 0;
    for (let k = 0; k < K; k++) { const v = ev(CA[hands[k]], CB[hands[k]]), r = v > me ? 2 : v === me ? 1 : 0; res[valid * K + k] = r; if (r > worst) worst = r; if (r === 1) ties++; }
    if (worst < 2) eq += 1 / (1 + ties); valid++;
  }
  return { res, pos, n: valid, K, eq: valid ? eq / valid : 0 };
}

export function think(S0, profiles, { iters = 4000, fmt = S0.fmt || String, random = Math.random } = {}) {
  const S = { ...S0, ids: S0.board.map(cid) }, { hero, bb } = S, h = hero.cards.map(cid), t0 = Date.now();
  const toCall = Math.max(0, S.currentBet - hero.roundBet), callAmt = Math.min(toCall, hero.stack), pot = S.pot, maxTo = hero.roundBet + hero.stack, minTo = Math.min(S.minRaiseTo, maxTo);
  const big = Math.max(...S.opponents.map((o) => o.roundBet + o.stack)), eff = Math.min(maxTo, big), effBB = eff / bb; S.short = effBB <= 15 ? effBB : 0;
  const ms = S.opponents.map((o) => model(o, S, profiles)), n = ms.length, one = n === 1 ? ms[0] : null, pf = percentile(h[0], h[1]);
  const odds = callAmt ? callAmt / (pot + callAmt) : 0, sim = runouts(h, S, ms, iters), eq = sim.eq;
  const margin = S.tournament && callAmt > hero.stack * 0.4 ? 0.05 : 0;
  let action, amount = 0, why, lesson, evOf = () => null; // evOf(choix, montant) : valeur estimée d'un coup, en jetons
  const set = (a, amt, w, l) => { action = a; amount = amt; why = w; lesson = l; };
  const raiseTo = (x) => { const v = clamp(Math.round(x), minTo, maxTo); return v >= maxTo * 0.6 || v >= eff * 0.75 && eff >= maxTo ? ['allin', maxTo] : ['raise', v]; };
  const passive = (w, l) => (toCall === 0 ? set('check', 0, w, l) : set('fold', 0, w, l));

  if (S.street === 'preflop') {
    const shutIn = callAmt >= hero.stack || S.opponents.every((o) => o.allIn);
    evOf = (k) => (toCall > 0 && ms.some((m) => m.o.actions.some(isAgg)) ? k === 'fold' ? 0 : k === 'call' ? eq * (shutIn ? 1 : S.inPosition ? 0.97 : 0.86) * (pot + callAmt) - callAmt : null : null);
    const raisers = ms.filter((m) => m.o.actions.some(isAgg)), limpers = ms.filter((m) => !m.o.actions.some(isAgg) && m.o.actions.some((a) => a.action === 'call')).length;
    const behind = Math.max(1, S.behind || 0), isBB = !S.behind, myRaises = hero.actions.filter(isAgg).length;
    const place = isBB ? 'de grosse blinde' : S.dealt === 2 ? 'au bouton, à deux' : behind === 1 ? 'de petite blinde' : behind === 2 ? 'au bouton' : behind === 3 ? 'juste avant le bouton' : 'en début de parole';
    if (!raisers.length && effBB <= 12 && !isBB && !limpers) {
      const max = maxStack(JAM, behind, h[0], h[1]), range = share(JAM, behind, Math.max(1, Math.min(15, Math.ceil(effBB))));
      const l = 'Tapis ou se coucher : sous 12 grosses blindes, une petite relance t\'engage déjà trop. Le tapis fait coucher les autres et évite les décisions difficiles après le flop.';
      if (max >= effBB) set('allin', maxTo, `Tu as ${effBB.toFixed(1).replace('.', ',')} BB et ${behind} joueur${behind > 1 ? 's' : ''} derrière toi. À l'équilibre, on fait tapis ici avec ${pct(range)} des mains, dont la tienne.`, l);
      else passive(`Tu as ${effBB.toFixed(1).replace('.', ',')} BB. Avec ${behind} joueur${behind > 1 ? 's' : ''} derrière toi, on fait tapis avec ${pct(range)} des mains, et la tienne n'en fait pas partie.`, l);
    } else if (!raisers.length) {
      const loose = ms.reduce((s, m) => s + m.d.vpipEst, 0) / n;
      let range = S.dealt === 2 ? 0.8 : behind === 1 ? 0.5 : behind === 2 ? 0.46 : behind === 3 ? 0.32 : behind === 4 ? 0.24 : 0.17;
      if (isBB) range = 0.24; if (limpers) range = Math.min(range, 0.3) * (limpers > 1 ? 0.75 : 1);
      range *= clamp(1.2 - loose * 0.6, 0.75, 1.1);
      const l = 'La position : plus tu parles tard, plus tu joues de mains, parce que tu vois ce que font les autres avant de décider.';
      if (pf <= range) { const [a, v] = raiseTo(bb * ((loose > 0.45 ? 3.5 : 2.5) + limpers)); set(a, v, `Tu es ${place} et personne n'a relancé. Ta main est dans le top ${pct(pf)}, et ici on relance avec environ le top ${pct(range)}.`, l); }
      else if (toCall > 0 && limpers && eq > odds + 0.06 && pf < 0.55) set('call', callAmt, `${limpers} joueur${limpers > 1 ? 's ont' : ' a'} juste payé : tu vois le flop pour pas cher avec une main jouable (${pct(eq)} de chances, il en faut ${pct(odds)}).`, 'Suivre après d\'autres : c\'est correct avec une main jouable et un prix bas.');
      else passive(toCall === 0 ? 'Tu es de grosse blinde et personne n\'a relancé : regarde le flop gratuitement.' : `Tu es ${place} avec une main du top ${pct(pf)}. Ici, on ne joue qu'environ le top ${pct(range)}.`, l);
    } else {
      const main = raisers[raisers.length - 1], r = main.r, price = pct(odds), allin = callAmt >= hero.stack || raisers.some((m) => m.o.allIn) && n === 1;
      const suited = hero.cards[0].s === hero.cards[1].s, real = allin ? 1 : (S.inPosition ? 0.97 : 0.86) + (suited ? 0.03 : 0) - (n > 2 ? 0.03 : 0);
      const valueR = myRaises ? Math.max(0.02, r * 0.35) : Math.max(0.025, r * 0.4);
      const stationy = main.d.foldEst < 0.35;
      if (!allin && pf <= valueR * (stationy ? 1.2 : 1) && eq > 0.5 / (n > 1 ? 1.35 : 1)) { const [a, v] = raiseTo(S.currentBet * (S.inPosition ? 3 : 3.6) + (pot - S.currentBet) * 0.4); set(a, v, `${main.o.name} ouvre avec environ le top ${pct(r)} des mains. La tienne est dans le top ${pct(pf)} : tu es devant, relance pour faire grossir le pot.`, 'Sur-relancer : avec une main nettement au-dessus de la range adverse, relance au lieu de suivre.'); }
      else if (eq * real >= odds + margin + 0.01) set('call', callAmt, `Contre la range de ${main.o.name} (environ le top ${pct(r)}), tu gagnes ${pct(eq)} du temps et le prix demande ${price}. ${S.inPosition ? 'Tu parleras après lui : c\'est un avantage.' : 'Tu parleras avant lui, donc il faut un peu de marge.'}`, 'Suivre une relance : compare tes chances au prix, et demande plus de marge quand tu parles en premier.');
      else passive(`Contre la range de ${main.o.name} (environ le top ${pct(r)}), tu gagnes ${pct(eq)} du temps pour un prix de ${price}${allin ? '' : S.inPosition ? '' : ', et tu parlerais en premier après le flop'}. C'est insuffisant.`, 'Respecter une relance : une main jolie en premier de parole ne l\'est plus forcément face à une relance.');
    }
  } else {
    const river = S.street === 'river', real = river ? 1 : S.inPosition ? 0.98 : 0.9;
    const evRaise = (to) => {
      const put = to - hero.roundBet, a = put / (pot + put);
      const F = ms.map((m) => (m.o.allIn ? 0 : clamp(m.d.foldEst * (0.55 + a * 1.1) * (toCall > 0 && m.aggressive ? 0.8 : 1), 0.03, 0.85)));
      let ev = 0, called = 0;
      for (let t = 0; t < sim.n; t++) {
        let gain = pot, state = 0, ties = 0, any = false;
        for (let k = 0; k < sim.K; k++) if (sim.pos[t * sim.K + k] <= 1 - F[k]) { any = true; const o = ms[k].o; gain += Math.max(0, Math.min(to, o.roundBet + o.stack) - o.roundBet); const r = sim.res[t * sim.K + k]; if (r > state) state = r; if (r === 1) ties++; }
        if (!any) ev += pot; else { called++; const mine = Math.min(put, Math.max(...ms.map((m) => m.o.roundBet + m.o.stack)) - hero.roundBet); ev += state === 2 ? -mine : (gain + mine) / (1 + ties) - mine; }
      }
      const pc = called / sim.n; ev /= sim.n;
      if (!river && to < maxTo) ev -= pc * put * (S.inPosition ? 0.04 : 0.1); // on peut se faire relancer, ou subir la suite du coup
      return { ev, pc };
    };
    const options = []; // valeur espérée de chaque coup, en jetons
    options.push(toCall === 0 ? { a: 'check', to: 0, ev: eq * real * pot } : { a: 'fold', to: 0, ev: 0 });
    if (toCall > 0) { const shut = callAmt >= hero.stack || one && one.o.allIn; options.push({ a: 'call', to: callAmt, ev: eq * (shut ? 1 : real) * (pot + callAmt) - callAmt - margin * (pot + callAmt) }); }
    const canRaise = hero.stack > toCall && S.opponents.some((o) => !o.allIn);
    if (canRaise) {
      const after = pot + callAmt, sizes = toCall === 0 ? [0.33, 0.55, 0.8, 1.1] : [0.6, 1]; const tos = new Set(sizes.map((f) => clamp(Math.round(hero.roundBet + callAmt + f * after), minTo, maxTo)));
      if (hero.stack <= after * 1.6) tos.add(maxTo);
      for (let to of tos) {
        if (to > maxTo * 0.75) to = maxTo;
        const { ev, pc } = evRaise(to);
        options.push({ a: to >= maxTo ? 'allin' : S.currentBet ? 'raise' : 'bet', to, ev, foldAll: 1 - pc });
      }
    }
    evOf = (k, to) => (k === 'raise' ? (canRaise ? evRaise(to).ev : null) : k === 'fold' ? 0 : (options.find((o) => o.a === k) || { ev: null }).ev);
    options.sort((x, y) => y.ev - x.ev);
    let best = options[0]; // coups quasi équivalents : on alterne, pour rester imprévisible
    const near = options.filter((o) => best.ev - o.ev < pot * 0.015); if (near.length > 1) best = near[Math.floor(random() * near.length)];
    const beaten = one ? `la range de ${one.o.name}` : `les ${n} adversaires`, F = best.foldAll;
    if (best.a === 'check') set('check', 0, `Tu gagnes ${pct(eq)} du temps contre ${beaten}. Miser ferait surtout coucher les mains que tu bats : check.`, 'Checker n\'est pas une faiblesse : une main moyenne préfère un petit pot.');
    else if (best.a === 'fold') set('fold', 0, `Il faut ${pct(odds)} de chances pour payer ${fmt(callAmt)} dans un pot de ${fmt(pot + callAmt)}. Contre les mains qui misent ainsi, tu n'en as que ${pct(eq)}.`, 'Une mise raconte quelque chose : compare ta main aux mains qui misent, pas à une main au hasard.');
    else if (best.a === 'call') set('call', callAmt, `Tu dois payer ${fmt(callAmt)} pour un pot de ${fmt(pot + callAmt)} : il faut ${pct(odds)} de chances, tu en as ${pct(eq)}.`, 'Le prix : au-dessus des chances demandées, payer rapporte sur le long terme.');
    else if (eq > 0.5 || n > 1 && eq > 1.35 / (n + 1)) set(best.a, best.to, `Tu gagnes ${pct(eq)} du temps contre ${beaten}. Cette taille rapporte le plus : assez de mains moins bonnes vont payer.`, 'Miser pour la valeur : quand tu es devant, fais payer les mains plus faibles et les tirages.');
    else if (F < 0.3) set(best.a, best.to, `Tu gagnes ${pct(eq)} du temps contre ${beaten}. Miser ou ${toCall ? 'suivre' : 'checker'} se valent presque ici : miser fait payer les tirages et te garde l'initiative.`, 'Coups équivalents : quand deux choix se valent, alterner empêche les autres de lire ton jeu.');
    else set(best.a, best.to, `Ta main est rarement la meilleure (${pct(eq)}), mais on devrait se coucher environ ${pct(F)} du temps face à cette mise. C'est un bluff rentable${!river && eq > 0.25 ? ', et tu peux encore t\'améliorer' : ''}.`, 'Bluffer : ça marche contre ceux qui savent se coucher, jamais contre ceux qui payent tout.');
  }
  let shut = 0; if (action === 'call' && callAmt >= hero.stack) { shut = callAmt; action = 'allin'; amount = maxTo; }
  const me = profiles.derived(hero.name);
  return {
    kind: shut ? 'call' : action === 'bet' || action === 'allin' ? 'raise' : action, evOf,
    action, amount, equity: eq, potOdds: odds, toCall: callAmt, why, lesson, ms: Date.now() - t0,
    label: shut ? `SUIVRE À TAPIS (${fmt(shut)})` : LABEL[action] + (amount && action !== 'fold' && action !== 'check' ? ` ${action === 'raise' ? 'à ' : ''}${fmt(amount)}` : ''),
    handName: S.board.length ? describe(evaluate([...hero.cards, ...S.board])) : `${shortName(hero.cards[0], hero.cards[1])} : top ${Math.max(1, Math.round(pf * 100))} % des mains de départ`,
    timing: `Prends ${me.avgTime ? `environ ${sec(me.avgTime)} (ton rythme habituel)` : '2 à 4 secondes'} : un rythme régulier ne donne aucun indice.`,
    opponents: ms.map((m) => ({ name: m.o.name, style: m.d.style.label, tell: m.tell, text: `${m.o.name} (${m.d.style.label}, ${m.d.hands} mains) : ${m.d.hands ? `VPIP ${pct(m.d.vpip)}, PFR ${pct(m.d.pfr)}, se couche face à une mise ${m.d.foldToBet == null ? '–' : pct(m.d.foldToBet)}. ` : ''}Il ${m.why}. Conseil : ${m.d.style.hint}.` })),
  };
}
