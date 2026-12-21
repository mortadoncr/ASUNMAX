import { Vision, describeError } from './vision.js';
import { Tracker } from './tracker.js';
import { Profiles } from '../engine/profiles.js';
import { advise } from '../engine/advisor.js';
import { parseCard } from '../engine/cards.js';
import { adviceHTML, statsTableHTML, cardHTML } from '../ui/render.js';

const $ = (id) => document.getElementById(id);
const profiles = new Profiles('poker-ia-coach');
const cfg = JSON.parse(localStorage.getItem('poker-ia-coach-cfg') || '{}');
['apiKey', 'pseudo', 'interval', 'fast', 'voice'].forEach((k) => { const el = $(k); if (el && cfg[k] != null) el.type === 'checkbox' ? (el.checked = cfg[k]) : (el.value = cfg[k]); });

let vision, tracker, stream, running = false, inFlight = false, lastShot = 0, lastAdviceKey = '', wakeLock = null;

function saveCfg() {
  Object.assign(cfg, { apiKey: $('apiKey').value.trim(), pseudo: $('pseudo').value.trim() || 'Moi', interval: Number($('interval').value), fast: $('fast').checked, voice: $('voice').checked });
  localStorage.setItem('poker-ia-coach-cfg', JSON.stringify(cfg));
}

$('start').onclick = async () => {
  saveCfg();
  if (!cfg.apiKey) return alert('Il faut une clé API Anthropic (console.anthropic.com).');
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  } catch (e) { return alert('Caméra refusée : ' + e.message + '\n(La page doit être ouverte en https.)'); }
  $('video').srcObject = stream; await $('video').play();
  vision = new Vision({ apiKey: cfg.apiKey, fast: cfg.fast });
  tracker = new Tracker(profiles, cfg.pseudo);
  $('setup').hidden = true; $('live').hidden = false; running = true;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  loop();
};
$('pause').onclick = () => { running = !running; $('pause').textContent = running ? '⏸' : '▶'; if (running) loop(); };
$('now').onclick = () => shoot(true);
$('back').onclick = () => { running = false; stream?.getTracks().forEach((t) => t.stop()); wakeLock?.release?.(); $('live').hidden = true; $('setup').hidden = false; };
$('statsBtn').onclick = () => { $('statsBox').innerHTML = statsTableHTML(profiles.all()); $('statsDlg').showModal(); };
$('resetStats').onclick = () => { if (confirm('Effacer tous les profils ?')) { profiles.reset(); $('statsBox').innerHTML = statsTableHTML([]); } };

function loop() {
  if (!running) return;
  if (!inFlight && Date.now() - lastShot >= cfg.interval) shoot();
  requestAnimationFrame(loop);
}

function grab() {
  const v = $('video'), max = 1280, k = Math.min(1, max / Math.max(v.videoWidth, v.videoHeight));
  const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75).split(',')[1];
}

async function shoot(force = false) {
  if (inFlight) return;
  inFlight = true; lastShot = Date.now();
  const t0 = performance.now(), shotAt = Date.now();
  $('status').textContent = '👁 lecture…';
  try {
    const r = await vision.read(grab());
    const ms = Math.round(performance.now() - t0);
    const state = tracker.update(r, shotAt);
    $('read').innerHTML = r.table_visible
      ? `Lu : ${r.hero_cards.join(' ') || '?'} | board ${r.board.join(' ') || '–'} | pot ${r.pot ?? '?'} | ${r.players.length} joueurs${r.hero_to_act ? ' | <b>à toi</b>' : ''}`
      : 'Aucune table lisible : cadre mieux l\'écran';
    $('status').textContent = `✓ ${(ms / 1000).toFixed(1)} s`;
    if (state) {
      const key = `${tracker.hand?.key}|${state.street}|${state.currentBet}|${state.pot}`;
      if (force || key !== lastAdviceKey) {
        lastAdviceKey = key;
        const a = advise(state, profiles);
        $('advice').innerHTML = adviceHTML(a);
        $('advice').hidden = false;
        if (cfg.voice && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(a.label.replace('(call)', '').replace('(parole)', '')), { lang: 'fr-FR' })); }
      }
    } else if (r.table_visible && !r.hero_to_act) {
      $('advice').hidden = true;
    }
  } catch (e) { $('status').textContent = '⚠ ' + describeError(e); }
  finally { inFlight = false; }
}

// ---- Mode manuel (sans caméra, sans réseau) ----
$('manualGo').onclick = () => {
  const cs = (s) => s.trim().split(/[\s,]+/).filter(Boolean).map(parseCard);
  const hero = cs($('mHero').value), board = cs($('mBoard').value);
  if (hero.length !== 2 || hero.includes(null) || board.includes(null)) return alert('Cartes au format Ah Kd (T = 10, s/h/d/c).');
  const n = Math.max(1, Number($('mOpps').value) || 1), toCall = Number($('mCall').value) || 0, pot = Number($('mPot').value) || 0;
  const state = { board, pot, currentBet: toCall, bb: 10, hero: { name: cfg.pseudo || 'Moi', cards: hero, stack: Number($('mStack').value) || 1000, roundBet: 0 },
    opponents: Array.from({ length: n }, (_, i) => ({ name: `Adversaire ${i + 1}`, stack: 1000, roundBet: 0, actions: toCall ? [{ street: board.length ? 'flop' : 'preflop', action: board.length ? 'bet' : 'raise' }] : [] })) };
  $('manualOut').innerHTML = `<div class="cards">${hero.map((c) => cardHTML(c)).join('')} ${board.map((c) => cardHTML(c)).join('')}</div>` + adviceHTML(advise(state, profiles));
};
