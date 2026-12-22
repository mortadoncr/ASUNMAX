// Table de poker : toi contre des bots, avec entraîneur ou conseils en direct.
import { restore, autosave, saveFile } from '../ui/backup.js'; // en premier : restaure les données avant leur lecture
import { Table } from './game.js';
import { botDecide, STYLES, BOT_NAMES } from './bots.js';
import { Profiles } from '../engine/profiles.js';
import { think } from '../brain/brain.js';
import { stateFor } from '../brain/state.js';
import qrcode from 'qrcode-generator';
import { encode } from '../lecteur/code.js';
import { Trainer, grade } from '../brain/trainer.js';
import { cardStr, SUIT_SYM } from '../engine/cards.js';
const nice2 = (c) => cardStr(c).replace('T', '10').replace(/[shdc]$/, (s) => SUIT_SYM[s]);
import { cardHTML, adviceHTML, statsTableHTML, esc } from '../ui/render.js';

const $ = (id) => document.getElementById(id);
const profiles = new Profiles('poker-ia-table'), trainer = new Trainer();
let feedback = '';
let toastTimer; function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500); }
let table, me, lastAct = {}, botTimer = null, autoTimer = null;
let opts = {}, level = 1, busted = [], finished = false;
const nice = (x) => { const steps = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 600, 800, 1000]; return steps.find((v) => v >= x) || Math.round(x / 100) * 100; };

// Montants affichés en grosses blindes ; la partie, elle, compte toujours en jetons
const inBB = (x) => Math.round((x / table.bb) * 100) / 100;
const bbs = (x) => `${inBB(x).toLocaleString('fr-FR')} BB`;
let raiseTo = 0, raiseMin = 0, raiseMax = 0;

$('go').onclick = () => {
  const name = $('name').value.trim() || 'Moi';
  const picks = [...document.querySelectorAll('.botpick:checked')].map((x) => x.value);
  if (!picks.length) return toast('Choisis au moins un bot');
  opts = { bb: +$('optBB').value, depth: +$('optDepth').value, mode: $('optMode').value, speed: +$('optSpeed').value, levelHands: +$('optLevel').value };
  level = 1; busted = []; finished = false;
  table = new Table({ sb: Math.max(1, opts.bb / 2), bb: opts.bb, startStack: opts.bb * opts.depth, onChange: render, onHandEnd });
  table.fmt = bbs; gameId = Math.random().toString(36).slice(2, 7); codeHand = 0;
  if ($('optCode').checked && innerWidth > 600 && innerHeight > 500) { $('code').checked = true; $('aide').value = 'non'; }
  me = table.addPlayer({ name });
  for (const st of picks) table.addPlayer({ name: BOT_NAMES[st], isBot: true, style: st });
  trainer.from = trainer.list.length; feedback = ''; adviceKey = '';
  $('lobby').hidden = true; $('game').hidden = false;
  table.startHand();
};

function onHandEnd(s) {
  profiles.recordHand(s); autosave();
  if (opts.mode === 'tournoi') {
    for (const p of table.players) if (p.stack === 0 && !busted.includes(p)) busted.push(p);
    const alive = table.players.filter((p) => p.stack > 0);
    if (alive.length === 1) { finished = true; return; }
    if (table.handNo % opts.levelHands === 0) { level++; table.bb = nice(table.bb * 1.5); table.sb = Math.max(1, Math.floor(table.bb / 2)); table.say(`⬆ Niveau ${level} : blindes ${table.sb}/${table.bb}`); }
  }
  autoTimer = setTimeout(() => { lastAct = {}; raiseTo = 0; table.startHand(); }, opts.speed < 1 ? 2500 : 5000);
}

function act(action, amount) {
  const h = table.hand; const prevLen = h.actions.length;
  if (table.toAct() !== me) return;
  const coach = $('aide').value === 'coach' ? think4me() : null, street = h.street, pot = table.pot(), bb = table.bb, board = h.board.map(nice2).join(' ');
  const err = table.act(me.id, action, amount);
  if (err) return toast(err);
  const rec = h.actions[prevLen]; if (rec) lastAct[me.id] = rec;
  if (coach && rec) {
    const g = grade(coach, rec, { bb, street, pot }), a1 = rec.action, amt = rec.amount ? ` ${a1 === 'raise' ? 'à ' : ''}${bbs(rec.amount)}` : '';
    const played = { fold: 'se coucher', check: 'check', call: 'suivre', bet: 'miser', raise: 'relancer' }[a1] + amt;
    feedback = trainer.feedback(g, coach, played);
    trainer.add({ t: Date.now(), street, level: g.level, cost: g.cost == null ? null : Math.round(g.cost * 100) / 100, mine: g.mine, best: g.best, cards: me.cards.map(nice2).join(' '), board, played, label: coach.label.toLowerCase().replace(/ bb/g, ' BB') });
    autosave();
  }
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

// Places autour de la table (toi en bas, puis sens horaire) : [x, y] en %, et position de la mise
const SPOTS = { 1: [[50, 12]], 2: [[17, 30], [83, 30]], 3: [[14, 46], [50, 12], [86, 46]], 4: [[13, 60], [27, 16], [73, 16], [87, 60]] };
const HERO = [50, 84];
let adviceKey = '', advice = null;
function think4me() { // un seul calcul par situation : le conseil ne change pas tout seul
  const h = table.hand, k = `${h.number}|${h.actions.length}`;
  if (k !== adviceKey) { adviceKey = k; advice = think(stateFor(table, me, { tournament: opts.mode === 'tournoi' }), profiles, { fmt: bbs }); }
  return advice;
}
let gameId = '', codeHand = 0, codeText = '';
function paintCode(h) { // code lu par l'appli iPhone ; en fin de main il est figé (les tapis sont recavés juste après)
  $('codeBox').hidden = !$('code').checked; if ($('codeBox').hidden) { codeText = ''; return; }
  if (h.ended && codeHand === h.number && codeText) return;
  const t = encode(table, me, { game: gameId, tournament: opts.mode === 'tournoi' }); codeHand = h.ended ? h.number : 0;
  if (t === codeText) return; codeText = t;
  const q = qrcode(0, 'L'); q.addData(t, 'Byte'); q.make(); const n = q.getModuleCount(); let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) { let w = 1; while (x + w < n && q.isDark(y, x + w)) w++; d += `M${x} ${y}h${w}v1h-${w}z`; x += w; }
  $('codeImg').innerHTML = `<svg viewBox="-4 -4 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><rect x="-4" y="-4" width="${n + 8}" height="${n + 8}" fill="#fff"/><path d="${d}"/></svg>`;
}
let turnKey = '', turnSince = 0;
setInterval(() => { const el = document.querySelector('.seat.toact .plast'); if (el) el.textContent = `Réfléchit, ${Math.floor((Date.now() - turnSince) / 1000)} s`; }, 250);

const LBL = { fold: 'Couché', check: 'Check', call: 'Suit', bet: 'Mise', raise: 'Relance', allin: 'Tapis' };

function render() {
  const h = table.hand, toAct = table.toAct();
  paintCode(h);
  const shown = new Map((h.result?.shown || []).map((s) => [s.id, s.cards]));
  $('handNo').textContent = `Main n°${h.number}`;
  $('levelInfo').textContent = `1 BB = ${table.bb} jetons (blindes ${table.sb}/${table.bb})` + (opts.mode === 'tournoi' ? ` · niveau ${level} · prochain dans ${opts.levelHands - (table.handNo % opts.levelHands || opts.levelHands) + 1} main(s)` : ' · partie libre (recave auto)');
  $('pot').textContent = `Pot ${bbs(table.pot())}`;
  $('board').innerHTML = [0, 1, 2, 3, 4].map((i) => (h.board[i] ? cardHTML(h.board[i], true) : '<span class="card empty big"></span>')).join('');
  const key = toAct ? `${h.number}|${h.actions.length}|${toAct.id}` : '';
  if (key !== turnKey) { turnKey = key; turnSince = Date.now(); }
  const mi = table.players.indexOf(me), n = table.players.length;
  $('seats').innerHTML = table.players.map((p, i) => {
    const k = (i - mi + n) % n, [x, y] = k === 0 ? HERO : SPOTS[n - 1][k - 1];
    const bx = k === 0 ? 50 : x + (50 - x) * 0.42, by = k === 0 ? 66 : y + (43 - y) * (x === 50 ? 0.5 : y < 30 ? 0.5 : 0.36);
    const live = p.inHand && !p.folded;
    const cards = p.id === me.id || shown.has(p.id) ? (shown.get(p.id) || p.cards || []).map((c) => cardHTML(c)).join('') : live ? cardHTML(null) + cardHTML(null) : '';
    const la = lastAct[p.id] && lastAct[p.id].street === h.street ? LBL[lastAct[p.id].allIn ? 'allin' : lastAct[p.id].action] : '';
    const state = toAct === p ? `Réfléchit, ${Math.floor((Date.now() - turnSince) / 1000)} s` : p.folded ? 'Couché' : p.stack === 0 && live && !h.ended ? 'À tapis' : la;
    return `<div class="seat ${toAct === p ? 'toact' : ''} ${p.folded ? 'folded' : ''} ${!p.inHand ? 'out' : ''}" style="--x:${x}%;--y:${y}%">
      <div class="pcards">${cards}</div>${p.id === table.buttonId ? '<span class="dealer" title="Donneur">D</span>' : ''}
      <div class="plate"><div class="pname">${esc(p.name)}</div><div class="pstack">${bbs(p.stack)}</div><div class="plast">${esc(state)}</div></div></div>
      ${p.roundBet && !h.ended ? `<div class="pbet" style="--bx:${bx}%;--by:${by}%"><span class="chip"></span>${bbs(p.roundBet)}</div>` : ''}`;
  }).join('');
  const myTurn = toAct === me;
  $('actions').hidden = !myTurn; $('dock').classList.toggle('turn', myTurn);
  if (myTurn) {
    const toCall = h.currentBet - me.roundBet, minTo = Math.min(h.currentBet + h.minRaise, me.roundBet + me.stack), maxTo = me.roundBet + me.stack;
    $('callBtn').textContent = toCall > 0 ? `Suivre ${bbs(Math.min(toCall, me.stack))}` : 'Check';
    raiseMin = minTo; raiseMax = maxTo; $('raiseRange').min = minTo; $('raiseRange').max = maxTo;
    setRaise(raiseTo);
  }
  // Aide : conseils en direct (calculés en avance), ou entraîneur (verdict seulement après ton coup)
  const aide = $('aide').value;
  if (aide === 'direct' && !h.ended && me.inHand && !me.folded && me.stack > 0) {
    $('brainBox').innerHTML = `<p class="pre">${myTurn ? 'À toi de jouer' : 'En avance, si rien ne change avant ton tour'}</p>` + adviceHTML(think4me()); $('brainBox').hidden = false;
  } else if (aide === 'coach') {
    $('brainBox').innerHTML = (myTurn ? '<p class="pre">À toi de jouer. Choisis ton coup, le verdict vient après.</p>' : '') + (feedback ? `${myTurn ? '<p class="note">Ton coup précédent :</p>' : ''}${feedback}` : myTurn ? '' : '<p class="note">Joue ton premier coup : l\'entraîneur le comparera à celui du moteur.</p>'); $('brainBox').hidden = false;
  } else $('brainBox').hidden = true;
  if (h.ended) $('result').innerHTML = (h.result.winners || []).map((w) => `${esc(w.name)} gagne ${bbs(w.amount)}${w.hand ? ` avec ${esc(w.hand)}` : ''}`).join('<br>') + `<br><small>Main suivante dans ${opts.speed < 1 ? '2,5' : '5'} s</small>`;
  else $('result').innerHTML = '';
  $('log').innerHTML = table.log.slice(-3).map(esc).join('<br>');
  if (opts.mode !== 'tournoi') { for (const p of table.players) if (p.stack === 0 && h.ended) p.stack = table.startStack; }
  else if (finished) {
    const order = [table.players.find((p) => p.stack > 0), ...busted.slice().reverse()];
    $('result').innerHTML = `${esc(order[0].name)} remporte le tournoi !<br><small>${order.map((p, i) => `${i + 1}. ${esc(p.name)}`).join(' · ')}</small><br><button onclick="location.reload()">Nouvelle partie</button>`;
  } else if (me.stack === 0 && h.ended) $('result').innerHTML += `<br><b>Tu es éliminé (${table.players.filter((p) => p.stack > 0).length + 1}e place). La fin du tournoi continue entre bots.</b>`;
  scheduleBot();
}

function setRaise(chips, typing = false) {
  raiseTo = Math.max(raiseMin, Math.min(raiseMax, Math.round(chips) || 0));
  $('raiseRange').value = raiseTo;
  if (!typing) $('raiseAmt').value = inBB(raiseTo);
  $('raiseBtn').textContent = `${table.hand.currentBet === 0 ? 'Miser' : 'Relancer à'} ${bbs(raiseTo)}`;
}
$('raiseRange').oninput = () => setRaise(+$('raiseRange').value);
$('raiseAmt').oninput = () => setRaise(+$('raiseAmt').value * table.bb, true);
$('raiseAmt').onchange = () => setRaise(raiseTo);
$('foldBtn').onclick = () => act('fold');
$('callBtn').onclick = () => act('call');
$('raiseBtn').onclick = () => act('raise', raiseTo);
$('allinBtn').onclick = () => act('allin');
document.querySelectorAll('[data-frac]').forEach((b) => (b.onclick = () => {
  const h = table.hand, toCall = h.currentBet - me.roundBet;
  const target = Math.round(me.roundBet + toCall + Number(b.dataset.frac) * (table.pot() + toCall));
  setRaise(target);
}));
$('code').onchange = () => render();
$('aide').onchange = () => { try { localStorage.setItem('poker-ia-aide', $('aide').value); } catch {} render(); };
try { const v = localStorage.getItem('poker-ia-aide'); if (v) $('aide').value = v; } catch {}
const openReport = () => { $('statsBox').innerHTML = trainer.report(); $('statsDlg').showModal(); $('statsDlg').scrollTop = 0; };
$('bilanBtn').onclick = openReport; $('bilanLobby').onclick = openReport;
$('quitBtn').onclick = () => location.reload();
$('saveBtn').onclick = saveFile;
$('loadFile').onchange = async () => { const f = $('loadFile').files[0]; if (!f) return; try { restore(await f.text()); autosave(); location.reload(); } catch (e) { toast(e.message.startsWith('Ce fichier') ? e.message : 'Sauvegarde illisible.'); } };
$('statsBtn').onclick = () => { $('statsBox').innerHTML = statsTableHTML(profiles.all()); $('statsDlg').showModal(); };
