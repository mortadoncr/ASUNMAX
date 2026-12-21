// Table de poker à projeter : toi contre des bots. Conçue pour être lisible par une caméra.
import { Table } from './game.js';
import { botDecide, STYLES, BOT_NAMES } from './bots.js';
import { Profiles } from '../engine/profiles.js';
import { advise } from '../engine/advisor.js';
import { cardHTML, adviceHTML, statsTableHTML, esc } from '../ui/render.js';

const $ = (id) => document.getElementById(id);
const profiles = new Profiles('poker-ia-table');
let table, me, lastAct = {}, botTimer = null, autoTimer = null;
let opts = {}, level = 1, busted = [], finished = false;
const nice = (x) => { const steps = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 600, 800, 1000]; return steps.find((v) => v >= x) || Math.round(x / 100) * 100; };

$('go').onclick = () => {
  const name = $('name').value.trim() || 'Moi';
  const picks = [...document.querySelectorAll('.botpick:checked')].map((x) => x.value);
  if (!picks.length) return alert('Choisis au moins un bot');
  opts = { bb: +$('optBB').value, depth: +$('optDepth').value, mode: $('optMode').value, speed: +$('optSpeed').value, levelHands: +$('optLevel').value };
  level = 1; busted = []; finished = false;
  table = new Table({ sb: Math.max(1, opts.bb / 2), bb: opts.bb, startStack: opts.bb * opts.depth, onChange: render, onHandEnd });
  me = table.addPlayer({ name });
  for (const st of picks) table.addPlayer({ name: BOT_NAMES[st], isBot: true, style: st });
  $('lobby').hidden = true; $('game').hidden = false;
  table.startHand();
};

function onHandEnd(s) {
  profiles.recordHand(s);
  if (opts.mode === 'tournoi') {
    for (const p of table.players) if (p.stack === 0 && !busted.includes(p)) busted.push(p);
    const alive = table.players.filter((p) => p.stack > 0);
    if (alive.length === 1) { finished = true; return; }
    if (table.handNo % opts.levelHands === 0) { level++; table.bb = nice(table.bb * 1.5); table.sb = Math.max(1, Math.floor(table.bb / 2)); table.say(`⬆ Niveau ${level} : blindes ${table.sb}/${table.bb}`); }
  }
  autoTimer = setTimeout(() => { lastAct = {}; table.startHand(); }, opts.speed < 1 ? 2500 : 5000);
}

function act(action, amount) {
  const h = table.hand; const prevLen = h.actions.length;
  const err = table.act(me.id, action, amount);
  if (err) return alert(err);
  if (h.actions.length > prevLen) lastAct[me.id] = h.actions[prevLen];
  render();
}

function scheduleBot() {
  clearTimeout(botTimer);
  const p = table.toAct(); if (!p || !p.isBot) return;
  const d = botDecide(table, p, opts.speed);
  const handNo = table.handNo, n = table.hand.actions.length;
  botTimer = setTimeout(() => {
    if (table.handNo !== handNo || table.hand.actions.length !== n) return;
    let e = table.act(p.id, d.action, d.amount); if (e) e = table.act(p.id, 'call');
    lastAct[p.id] = table.hand.actions[n];
    render();
  }, d.delay);
}

const LBL = { fold: 'Couché', check: 'Check', call: 'Suit', bet: 'Mise', raise: 'Relance', allin: 'Tapis' };

function render() {
  const h = table.hand, toAct = table.toAct();
  const shown = new Map((h.result?.shown || []).map((s) => [s.id, s.cards]));
  $('handNo').textContent = `Main n°${h.number}`;
  $('levelInfo').textContent = `Blindes ${table.sb}/${table.bb}` + (opts.mode === 'tournoi' ? ` · niveau ${level} · prochain dans ${opts.levelHands - (table.handNo % opts.levelHands || opts.levelHands) + 1} main(s)` : ' · partie libre (recave auto)');
  $('pot').textContent = `Pot total : ${table.pot()}`;
  $('board').innerHTML = [0, 1, 2, 3, 4].map((i) => (h.board[i] ? cardHTML(h.board[i], true) : '<span class="card empty big"></span>')).join('');
  $('seats').innerHTML = table.players.map((p) => {
    const cards = p.id === me.id || shown.has(p.id) ? (shown.get(p.id) || p.cards).map((c) => cardHTML(c)).join('') : p.inHand && !p.folded ? cardHTML(null) + cardHTML(null) : '';
    const la = lastAct[p.id] && lastAct[p.id].street === h.street ? LBL[lastAct[p.id].allIn ? 'allin' : lastAct[p.id].action] : p.folded ? 'Couché' : '';
    return `<div class="seat ${toAct === p ? 'toact' : ''} ${p.folded ? 'folded' : ''} ${p.id === me.id ? 'hero' : ''}">
      ${p.id === table.buttonId ? '<span class="dealer">D</span>' : ''}
      <div class="pname">${esc(p.name)}${p.isBot ? ` <small>bot ${esc(STYLES[p.style].label)}</small>` : ''}</div>
      <div class="pcards">${cards}</div>
      <div class="pstack">Tapis : ${p.stack}</div>
      <div class="pbet">${p.roundBet ? `Mise : ${p.roundBet}` : 'Mise : 0'}</div>
      <div class="plast">${toAct === p ? 'À LUI DE JOUER…' : esc(la)}</div></div>`;
  }).join('');
  const myTurn = toAct === me;
  $('actions').hidden = !myTurn;
  if (myTurn) {
    const toCall = h.currentBet - me.roundBet, minTo = Math.min(h.currentBet + h.minRaise, me.roundBet + me.stack), maxTo = me.roundBet + me.stack;
    $('callBtn').textContent = toCall > 0 ? `Suivre ${Math.min(toCall, me.stack)}` : 'Check';
    $('raiseAmt').min = minTo; $('raiseAmt').max = maxTo; if (+$('raiseAmt').value < minTo || +$('raiseAmt').value > maxTo) $('raiseAmt').value = minTo;
    $('raiseBtn').textContent = h.currentBet === 0 ? 'Miser' : 'Relancer à';
    $('turnBanner').hidden = false;
  } else $('turnBanner').hidden = true;
  // Cerveau intégré (affichage direct, sans caméra)
  if ($('brain').checked && myTurn) {
    const opponents = table.players.filter((p) => p !== me && p.inHand && !p.folded)
      .map((p) => ({ name: p.name, stack: p.stack, roundBet: p.roundBet, actions: h.actions.filter((a) => a.pid === p.id) }));
    const a = advise({ tournament: opts.mode === 'tournoi', street: h.street, board: h.board, pot: table.pot(), currentBet: h.currentBet, minRaiseTo: h.currentBet + h.minRaise, bb: table.bb,
      hero: { name: me.name, cards: me.cards, stack: me.stack, roundBet: me.roundBet }, opponents }, profiles);
    $('brainBox').innerHTML = adviceHTML(a); $('brainBox').hidden = false;
  } else $('brainBox').hidden = true;
  if (h.ended) $('result').innerHTML = (h.result.winners || []).map((w) => `🏆 ${esc(w.name)} gagne ${w.amount}${w.hand ? ` avec ${esc(w.hand)}` : ''}`).join('<br>') + '<br><small>Main suivante dans 5 s…</small>';
  $('result').hidden = !h.ended;
  $('log').innerHTML = table.log.slice(-12).map(esc).join('<br>');
  if (opts.mode !== 'tournoi') { for (const p of table.players) if (p.stack === 0 && h.ended) p.stack = table.startStack; }
  else if (finished) {
    const order = [table.players.find((p) => p.stack > 0), ...busted.slice().reverse()];
    $('result').innerHTML = `🏆 ${esc(order[0].name)} remporte le tournoi !<br><small>${order.map((p, i) => `${i + 1}. ${esc(p.name)}`).join(' · ')}</small><br><button onclick="location.reload()">Nouvelle partie</button>`;
    $('result').hidden = false;
  } else if (me.stack === 0 && h.ended) $('result').innerHTML += `<br><b>Tu es éliminé (${table.players.filter((p) => p.stack > 0).length + 1}e place). La fin du tournoi continue entre bots.</b>`;
  scheduleBot();
}

$('foldBtn').onclick = () => act('fold');
$('callBtn').onclick = () => act('call');
$('raiseBtn').onclick = () => act('raise', +$('raiseAmt').value);
$('allinBtn').onclick = () => act('allin');
document.querySelectorAll('[data-frac]').forEach((b) => (b.onclick = () => {
  const h = table.hand, toCall = h.currentBet - me.roundBet;
  const target = Math.round(me.roundBet + toCall + Number(b.dataset.frac) * (table.pot() + toCall));
  $('raiseAmt').value = Math.max(+$('raiseAmt').min, Math.min(+$('raiseAmt').max, target));
}));
$('brain').onchange = () => render();
$('statsBtn').onclick = () => { $('statsBox').innerHTML = statsTableHTML(profiles.all()); $('statsDlg').showModal(); };
