// Le "cerveau" : calcule le coup conseillé + une explication pédagogique en français.
// Tout est local et rapide (~100 ms) : pas de LLM dans la boucle de décision.
import { evaluate, category, topRank, describe } from './evaluator.js';
import { simulate } from './montecarlo.js';
import { percentile, shortName } from './preflop.js';
import { cid } from './cards.js';

const pct = (x) => `${Math.round(x * 100)} %`;
const sec = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const isAgg = (a) => a.action === 'bet' || a.action === 'raise' || a.action === 'allin';

// Force d'une main sur le board actuel : 2 forte, 1 moyenne, 0 faible
function madeClass(cards, board) {
  if (board.length < 3) return 1;
  const s = evaluate([...cards, ...board]), c = category(s);
  if (c >= 2) return 2;
  if (c === 1) { const topBoard = Math.max(...board.map((b) => b.r)); return topRank(s) >= topBoard ? 2 : 1; }
  return 0;
}

function oppModel(opp, profiles, street) {
  const d = profiles.derived(opp.name);
  const acts = opp.actions || [];
  const pre = acts.filter((a) => a.street === 'preflop');
  let range, rangeWhy;
  if (pre.some((a) => a.action === 'raise' || a.action === 'allin')) { range = d.pfrEst; rangeWhy = `a relancé avant le flop, donc environ le top ${pct(range)} des mains`; }
  else if (pre.some((a) => a.action === 'call')) { range = d.vpipEst; rangeWhy = `a payé avant le flop, donc environ le top ${pct(range)}`; }
  else { range = 1; rangeWhy = 'pas encore d\'action volontaire, range large'; }
  const post = acts.filter((a) => a.street !== 'preflop');
  const aggs = post.filter(isAgg), calls = post.filter((a) => a.action === 'call');
  let bluff = d.bluffEst, tellLine = null;
  const last = aggs[aggs.length - 1];
  if (last && last.street === street && last.timeMs != null && d.strongAvg != null && d.weakAvg != null) {
    const ds = Math.abs(last.timeMs - d.strongAvg), dw = Math.abs(last.timeMs - d.weakAvg);
    if (dw < ds * 0.6) { bluff = Math.min(0.9, bluff * 1.6); tellLine = `⏱ ${opp.name} a misé en ${sec(last.timeMs)}. Ses bluffs montrés prennent ~${sec(d.weakAvg)}, ses grosses mains ~${sec(d.strongAvg)} : ça ressemble à un BLUFF.`; }
    else if (ds < dw * 0.6) { bluff *= 0.5; tellLine = `⏱ ${opp.name} a misé en ${sec(last.timeMs)}, comme quand il a une grosse main (~${sec(d.strongAvg)}) : méfiance.`; }
  }
  const n = aggs.length;
  const accept = (cards, board) => {
    if (board.length < 3) return 1;
    const m = madeClass(cards, board);
    if (n > 0) return m === 2 ? 1 : m === 1 ? Math.min(1, 0.4 + bluff * 0.6) ** n : bluff ** n;
    if (calls.length) return m === 0 ? 0.4 : 1; // il a payé : il a au moins un tirage ou une paire
    return 1;
  };
  return { name: opp.name, d, range, rangeWhy, bluff, tellLine, aggressive: n > 0, accept };
}

const LABEL = { fold: 'SE COUCHER', check: 'CHECK (parole)', call: 'SUIVRE (call)', bet: 'MISER', raise: 'RELANCER', allin: 'TAPIS (all-in)' };

/**
 * state = { street, board:[card], pot, currentBet, minRaiseTo?, bb,
 *           hero:{ name, cards:[card,card], stack, roundBet },
 *           opponents:[{ name, stack, roundBet, actions:[{street, action, timeMs}] }] }   (adversaires encore dans le coup)
 */
export function advise(state, profiles, { iters = 1800 } = {}) {
  const { hero, board, bb = 10, fmt = String } = state; // fmt : façon d'écrire les montants
  const street = state.street || (board.length === 0 ? 'preflop' : board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river');
  const opps = state.opponents.map((o) => oppModel(o, profiles, street));
  const n = Math.max(1, opps.length);
  const pot = state.pot;
  const toCall = Math.max(0, (state.currentBet || 0) - (hero.roundBet || 0));
  const callAmt = Math.min(toCall, hero.stack);
  const maxTo = (hero.roundBet || 0) + hero.stack;
  const minTo = Math.min(state.minRaiseTo || ((state.currentBet || 0) + Math.max(bb, state.currentBet || 0)), maxTo);

  const t0 = Date.now();
  const equity = simulate({ hero: hero.cards, board, opps: opps.map((o) => ({ pct: o.range, accept: o.accept })), iters });
  const fair = 1 / (n + 1);
  const raiseT = fair + (1 - fair) * 0.35, betT = fair + (1 - fair) * 0.22;
  const potOdds = callAmt > 0 ? callAmt / (pot + callAmt) : 0;
  let margin = street === 'preflop' ? 0.05 : 0.02;
  // En tournoi, survivre compte : on paye un tapis un peu moins large
  if (state.tournament && callAmt >= hero.stack * 0.5) margin += 0.05;
  const sizeTo = (frac) => clamp(Math.round((hero.roundBet || 0) + callAmt + frac * (pot + callAmt)), minTo, maxTo);
  const main = opps.length === 1 ? opps[0] : opps.find((o) => o.aggressive) || null;

  let action, amount = 0, why, lesson;
  // Petit tapis (≤ 12 grosses blindes) avant le flop, personne n'a relancé : stratégie « tapis ou se coucher »
  const effBB = Math.min((hero.roundBet || 0) + hero.stack, Math.max(...state.opponents.map((o) => (o.roundBet || 0) + o.stack))) / bb;
  const unopened = (state.currentBet || 0) <= bb;
  const pf = percentile(cid(hero.cards[0]), cid(hero.cards[1]));
  if (street === 'preflop' && unopened && effBB <= 12) {
    // plus le tapis est petit et moins il y a de joueurs, plus on pousse large
    const pushRange = Math.min(0.65, (2.4 / Math.max(effBB, 1)) * (n <= 2 ? 1.4 : n <= 4 ? 1 : 0.75));
    if (pf <= pushRange) {
      action = 'allin'; amount = maxTo;
      why = `Tu n'as que ${effBB.toFixed(1).replace('.', ',')} grosses blindes : pas la place de relancer puis de jouer après le flop. Ta main est dans le top ${pct(pf)}, et avec ce tapis on fait tapis avec le top ${pct(pushRange)}. Souvent tout le monde se couche et tu ramasses les blindes.`;
    } else if (toCall === 0) {
      action = 'check'; why = `Petit tapis (${effBB.toFixed(1).replace('.', ',')} BB) et main faible (top ${pct(pf)}) : tu es déjà de grosse blinde, regarde le flop gratuitement.`;
    } else {
      action = 'fold'; why = `Petit tapis (${effBB.toFixed(1).replace('.', ',')} BB) : soit tapis, soit tu te couches. Ta main (top ${pct(pf)}) est en dehors de la zone de tapis (top ${pct(pushRange)}), donc tu te couches et tu attends mieux.`;
    }
    lesson = 'Push/fold : sous ~12 grosses blindes, on ne relance plus « un peu » : soit tapis, soit on se couche. Le tapis met la pression maximale et évite les décisions difficiles après le flop.';
  } else if (street === 'preflop' && unopened) {
    // Personne n'a relancé : on ouvre (relance) ou on se couche ; rarement « suivre »
    const openRange = n <= 1 ? 0.6 : n === 2 ? 0.4 : n === 3 ? 0.3 : n <= 5 ? 0.22 : 0.15;
    if (pf <= openRange) {
      action = 'raise'; amount = clamp(Math.round(bb * (n <= 2 ? 2.5 : 3)), minTo, maxTo);
      if (amount >= maxTo * 0.5) { action = 'allin'; amount = maxTo; }
      why = `Personne n'a relancé et ta main est dans le top ${pct(pf)}. Avec ${n} adversaire${n > 1 ? 's' : ''} encore à parler, on ouvre avec environ le top ${pct(openRange)} : relance pour prendre l'initiative.`;
      lesson = 'Ouvrir en relançant : quand tu entres dans un coup, relance plutôt que de suivre (« limper »). Tu peux gagner les blindes tout de suite, et sinon tu as l\'initiative.';
    } else if (toCall === 0) {
      action = 'check'; why = `Tu es de grosse blinde et personne n'a relancé : regarde le flop gratuitement avec ta main (top ${pct(pf)}).`;
      lesson = 'Grosse blinde : quand personne n\'a relancé, le flop est gratuit. Pas besoin de relancer une main moyenne.';
    } else {
      action = 'fold'; why = `Ta main (top ${pct(pf)}) est trop faible pour ouvrir avec ${n} adversaire${n > 1 ? 's' : ''} : on ouvre seulement avec le top ${pct(openRange)}. Couche-toi, ça ne coûte rien.`;
      lesson = 'Sélection des mains : plus il reste de joueurs à parler, plus il faut une bonne main pour entrer dans le coup.';
    }
  } else if (toCall === 0) {
    if (equity >= betT) {
      const station = main && main.d.foldToBet != null && main.d.foldToBet < 0.3;
      const frac = equity > 0.8 ? 0.75 : station ? 0.8 : 0.55;
      action = street === 'preflop' ? 'raise' : 'bet';
      amount = street === 'preflop' ? clamp(Math.round(3 * bb + (state.currentBet || 0)), minTo, maxTo) : sizeTo(frac);
      why = `Tu es devant (${pct(equity)} d'equity, la part équitable serait de ${pct(fair)}). Mise pour te faire payer par les mains plus faibles.` +
        (station ? ` ${main.name} paye beaucoup (se couche seulement ${pct(main.d.foldToBet)} du temps face à une mise) : mise gros.` : '');
      lesson = 'Value bet : quand tu as probablement la meilleure main, mise. Checker laisse l\'adversaire voir des cartes gratuites.';
    } else if (street !== 'preflop' && opps.length === 1 && main.d.hands >= 5 && (main.d.foldEst > 0.55 || (equity > 0.3 && main.d.foldEst > 0.42))) {
      action = 'bet'; amount = sizeTo(0.5);
      why = `Ta main n'est pas assez forte pour une mise de valeur, mais ${main.name} se couche ${pct(main.d.foldEst)} du temps face à une mise. Un bluff d'une demi-pot n'a besoin de marcher qu'une fois sur trois pour être rentable.` +
        (equity > 0.3 ? ' En plus tu as des outs pour t\'améliorer (semi-bluff).' : '');
      lesson = 'Bluff : il marche contre les joueurs qui se couchent souvent, presque jamais contre une "calling station".';
    } else {
      action = 'check';
      why = `Avec ${pct(equity)} d'equity, ta main est moyenne : check pour voir la suite sans gonfler le pot.`;
      lesson = 'Checker n\'est pas une faiblesse : avec une main moyenne, on contrôle la taille du pot.';
    }
  } else {
    const callIsAllIn = callAmt >= hero.stack;
    if (!callIsAllIn && equity >= raiseT) {
      action = 'raise';
      amount = street === 'preflop' ? clamp(Math.round(state.currentBet * 3), minTo, maxTo) : sizeTo(0.75);
      if (amount >= maxTo * 0.6) { action = 'allin'; amount = maxTo; }
      why = `Ta main est très forte ici (${pct(equity)} d'equity contre la range estimée). Relance pour construire le pot.`;
      lesson = 'Relancer pour la valeur : avec une main forte, fais grossir le pot pendant que les autres veulent encore payer.';
    } else if (equity >= potOdds + margin) {
      action = 'call';
      why = `Tu dois payer ${fmt(callAmt)} pour un pot de ${fmt(pot + callAmt)}, donc il te faut ${pct(potOdds)} d'equity. Tu en as ${pct(equity)} : suivre est rentable sur le long terme.`;
      lesson = state.tournament && callAmt >= hero.stack * 0.5 ? 'En tournoi, être éliminé coûte plus que perdre des jetons : on paye un tapis seulement avec une marge d\'avance.' : 'Pot odds : compare toujours ton equity au rapport mise à payer / (pot + mise). Au-dessus, tu payes ; en dessous, tu te couches.';
    } else if (main && opps.length === 1 && main.bluff > 0.4 && equity >= potOdds - 0.05) {
      action = 'call';
      why = `C'est un peu juste (${pct(equity)} pour ${pct(potOdds)} nécessaires), mais ${main.name} bluffe souvent (${pct(main.bluff)} estimé) : paye pour attraper le bluff.`;
      lesson = 'Bluff catch : contre un joueur qui bluffe beaucoup, on paye avec des mains moyennes qu\'on coucherait contre un joueur honnête.';
    } else {
      action = 'fold';
      why = `Il te faut ${pct(potOdds)} d'equity pour suivre (${fmt(callAmt)} à payer pour un pot de ${fmt(pot + callAmt)}) et tu n'en as que ${pct(equity)}. Se coucher économise des jetons.`;
      lesson = 'Savoir se coucher : le poker se gagne en évitant de payer quand les cotes ne sont pas bonnes.';
    }
    if (action === 'call' && callIsAllIn) { action = 'allin'; amount = maxTo; var callAllIn = callAmt; }
  }
  if (action === 'call') amount = callAmt;

  // Description de la main
  let handName;
  if (board.length === 0) {
    handName = `${shortName(hero.cards[0], hero.cards[1])} : top ${Math.max(1, Math.round(pf * 100))} % des mains de départ · ${effBB.toFixed(0)} BB`;
  } else handName = describe(evaluate([...hero.cards, ...board]));

  // Conseil de timing pour toi
  const me = profiles.derived(hero.name);
  let timing = `Prends ${me.avgTime ? `environ ${sec(me.avgTime)} (ton rythme habituel)` : '2 à 4 secondes'} : un timing régulier ne donne aucun indice.`;
  if (me.tell) timing += ` ⚠ Tes propres stats montrent que tu ${me.tell} : attention, les autres peuvent le voir.`;

  const oppLines = opps.map((o) => {
    const d = o.d;
    const stats = d.hands ? `VPIP ${pct(d.vpip)}, PFR ${pct(d.pfr)}, AF ${d.af == null ? '–' : d.af.toFixed(1)}, se couche face à une mise ${d.foldToBet == null ? '–' : pct(d.foldToBet)}` : 'aucune donnée';
    const seen = d.lastSeen && Date.now() - d.lastSeen > 3600e3 ? ` Déjà croisé (dernière partie le ${new Date(d.lastSeen).toLocaleDateString('fr-FR')}).` : '';
    return { name: o.name, style: d.style.label, text: `${o.name} (${d.style.label}, ${d.hands} mains) : ${stats}.${seen} Il ${o.rangeWhy}. Conseil : ${d.style.hint}.`, tell: o.tellLine };
  });

  return {
    action, amount, label: typeof callAllIn !== 'undefined' && callAllIn ? `SUIVRE À TAPIS (${fmt(callAllIn)})` : LABEL[action] + (amount && action !== 'fold' && action !== 'check' ? ` ${action === 'raise' ? 'à ' : ''}${fmt(amount)}` : ''),
    equity, potOdds, toCall: callAmt, handName, why, lesson, timing, opponents: oppLines, ms: Date.now() - t0,
  };
}
