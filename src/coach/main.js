import { Vision, LocalVision, describeError } from './vision.js';
import { Tracker } from './tracker.js';
import { Profiles } from '../engine/profiles.js';
import { advise } from '../engine/advisor.js';
import { parseCard } from '../engine/cards.js';
import { adviceHTML, statsTableHTML, cardHTML } from '../ui/render.js';

const $ = (id) => document.getElementById(id);
const profiles = new Profiles('poker-ia-coach');
navigator.storage?.persist?.().catch(() => {});
if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) $('standaloneWarn').hidden = false;
const cfg = JSON.parse(localStorage.getItem('poker-ia-coach-cfg') || '{}');
['provider', 'ollamaUrl', 'ollamaModel', 'apiKey', 'pseudo', 'interval', 'voice', 'tournoi', 'trigger'].forEach((k) => { const el = $(k); if (el && cfg[k] != null) el.type === 'checkbox' ? (el.checked = cfg[k]) : (el.value = cfg[k]); });

let vision, tracker, stream, running = false, inFlight = false, lastShot = 0, lastAdviceKey = '', wakeLock = null;

// Qui lit l'image : Claude (payant, fiable) ou l'IA ouverte de ton ordinateur (gratuit)
const isLocal = () => cfg.provider === 'ollama';
const makeVision = () => (isLocal() ? new LocalVision({ url: cfg.ollamaUrl, model: cfg.ollamaModel }) : new Vision({ apiKey: cfg.apiKey }));
function needSetup() {
  if (isLocal()) return /^https:\/\//.test(cfg.ollamaUrl) ? null : 'Mets l\'adresse https du tunnel de ton ordinateur (voir le guide).';
  return cfg.apiKey ? null : 'Il faut une clé API Anthropic (console.anthropic.com).';
}
function showProvider() { const l = $('provider').value === 'ollama'; $('claudeBox').hidden = l; $('ollamaBox').hidden = !l; }
$('provider').onchange = showProvider; showProvider();
$('testLocal').onclick = async () => {
  saveCfg(); const out = $('testOut');
  if (!/^https:\/\//.test(cfg.ollamaUrl)) { out.textContent = '⚠ L\'adresse doit commencer par https://'; return; }
  out.textContent = '⏳ Test…';
  try {
    const lv = new LocalVision({ url: cfg.ollamaUrl, model: cfg.ollamaModel }), t0 = performance.now(), { ok, names } = await lv.check();
    out.textContent = ok ? `✅ Ordinateur connecté (${Math.round(performance.now() - t0)} ms), modèle ${lv.model} installé.`
      : `⚠ Connecté, mais le modèle ${lv.model} n'est pas installé. Modèles trouvés : ${names.join(', ') || 'aucun'}.`;
  } catch (e) { out.textContent = '⚠ ' + e.message; }
};

function saveCfg() {
  Object.assign(cfg, { provider: $('provider').value, ollamaUrl: $('ollamaUrl').value.trim(), ollamaModel: $('ollamaModel').value.trim(), apiKey: $('apiKey').value.trim(), pseudo: $('pseudo').value.trim() || 'Moi', trigger: $('trigger').value, interval: Number($('interval').value), tournoi: $('tournoi').checked, voice: $('voice').checked });
  localStorage.setItem('poker-ia-coach-cfg', JSON.stringify(cfg));
}

// Affiche toute erreur à l'écran (sinon, sur iPhone, un bouton « ne fait rien » sans explication)
const showErr = (msg) => { const b = $('errBox'); b.textContent = '⚠ ' + msg; b.hidden = false; if (!$('live').hidden) $('status').textContent = '⚠ ' + msg; };
window.addEventListener('error', (e) => showErr(e.message));
window.addEventListener('unhandledrejection', (e) => showErr(e.reason?.message || String(e.reason)));

$('start').onclick = async () => {
  $('errBox').hidden = true;
  saveCfg();
  { const m = needSetup(); if (m) return showErr(m); }
  if (!navigator.mediaDevices?.getUserMedia) return showErr('Caméra indisponible : ouvre la page en https dans Safari.');
  $('start').disabled = true; $('start').textContent = '⏳ Ouverture de la caméra…';
  try {
    stream = await openCamera();
    // Sur iPhone, la vidéo doit être visible AVANT play(), sinon elle ne démarre jamais
    $('setup').hidden = true; $('live').hidden = false;
    const v = $('video'); v.setAttribute('playsinline', ''); v.setAttribute('webkit-playsinline', ''); v.muted = true; v.srcObject = stream;
    v.play().catch(() => {}); // sur iPhone la promesse peut ne jamais se résoudre : on attend les images, pas la promesse
    if (!(await waitFrames(v, 4000))) {
      // Safari bloque la lecture sans geste : un toucher de l'utilisateur la débloque
      $('tapPlay').hidden = false;
      await new Promise((res) => { $('tapPlay').onclick = () => { v.play().catch(() => {}); res(); }; });
      $('tapPlay').hidden = true;
      if (!(await waitFrames(v, 6000))) {
        // iOS coupe parfois la piste aussitôt : on réessaie une fois avec des réglages minimaux
        if (stream.getVideoTracks()[0]?.readyState === 'ended') {
          stream.getTracks().forEach((t) => t.stop());
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
          v.srcObject = stream; v.play().catch(() => {});
        }
        if (!(await waitFrames(v, 5000))) throw new Error('aucune image reçue de la caméra. ' + diag(stream, v));
      }
    }
    vision = makeVision();
    tracker = new Tracker(profiles, cfg.pseudo);
    running = true; setupTrigger();
    try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
    loop();
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    $('live').hidden = true; $('setup').hidden = false;
    showErr(e.name === 'NotAllowedError' ? 'Caméra refusée. Réglages → Safari → Caméra → Autoriser (ou Réglages → Confidentialité → Caméra), puis réessaie.' : 'Caméra : ' + (e.message || e.name));
  } finally { $('start').disabled = false; $('start').textContent = '🎥 Démarrer la caméra'; }
};
async function openCamera() {
  let st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  await new Promise((r) => setTimeout(r, 300));
  if (st.getVideoTracks()[0]?.readyState === 'ended') { // piste coupée tout de suite : réessai simple
    st.getTracks().forEach((t) => t.stop());
    st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  }
  return st;
}

// Attend que la vidéo reçoive vraiment des images
async function waitFrames(v, ms) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (v.videoWidth > 0 && v.readyState >= 2) return true; await new Promise((r) => setTimeout(r, 150)); }
  return false;
}
function diag(stream, v) {
  const tr = stream?.getVideoTracks?.()[0], st = tr?.getSettings?.() || {};
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  return `[diagnostic : piste=${tr ? tr.readyState : 'aucune'}, active=${tr?.enabled}, muette=${tr?.muted}, ${st.width || '?'}x${st.height || '?'}, ` +
    `vidéo=${v.videoWidth}x${v.videoHeight} état=${v.readyState}, appli écran d'accueil=${standalone ? 'oui' : 'non'}, ${navigator.userAgent.match(/OS [\d_]+/)?.[0] || ''}]` +
    (standalone ? ' → Essaie en ouvrant la page directement dans Safari (pas depuis l\'icône).' : '');
}

$('pause').onclick = () => { running = !running; $('pause').textContent = running ? '⏸' : '▶'; if (running) loop(); };
$('now').onclick = () => shoot(true, true);
$('back').onclick = () => { running = false; stream?.getTracks().forEach((t) => t.stop()); wakeLock?.release?.(); $('live').hidden = true; $('setup').hidden = false; };
$('status').onclick = () => { $('read').hidden = !$('read').hidden; };
$('statsBtn').onclick = () => { $('statsBox').innerHTML = statsTableHTML(profiles.all()); $('statsDlg').showModal(); };
$('exportStats').onclick = () => {
  const blob = new Blob([profiles.export()], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `poker-ia-profils-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('importStats').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const n = profiles.import(await f.text()); alert(`${n} profils importés`); $('statsBox').innerHTML = statsTableHTML(profiles.all()); }
  catch { alert('Fichier invalide'); }
  e.target.value = '';
};
$('resetStats').onclick = () => { if (confirm('Effacer tous les profils ?')) { profiles.reset(); $('statsBox').innerHTML = statsTableHTML([]); } };

// Déclenchement des photos (c'est là que se joue le coût) :
//  - 'tour'    : on surveille en local la zone qui s'allume quand c'est à toi, 1 photo par tour (le moins cher)
//  - 'manuel'  : 1 photo quand tu touches l'écran
//  - 'continu' : photo dès que l'écran change (mesure les temps de réflexion, plus cher)
let lastThumb = null, lastSent = 0, skipped = 0, turnRef = null, turnFired = false, offSince = 0, calibrating = false;
function costTxt() { return `${vision.calls} photo${vision.calls > 1 ? 's' : ''} · ${vision.local ? '💻 gratuit' : (vision.spent * 100).toFixed(2).replace('.', ',') + ' c$'}`; }
function loop() {
  if (!running) return;
  if (!inFlight && Date.now() - lastShot >= (cfg.trigger === 'continu' ? cfg.interval : 300)) {
    lastShot = Date.now();
    if (cfg.trigger === 'continu') {
      const th = thumb();
      if (!lastThumb || diff(th, lastThumb) > 6 || Date.now() - lastSent > 20000) { lastThumb = th; shoot(); }
      else { skipped++; $('status').textContent = `💤 ${costTxt()}`; }
    } else if (cfg.trigger === 'tour' && turnRef) {
      const on = diff(patch(turnRef.x, turnRef.y), turnRef.sample) < 22;
      if (on && !turnFired) { turnFired = true; setTimeout(() => shoot(true, true), 350); } // petit délai : l'écran finit de s'afficher
      if (!on) { if (!offSince) offSince = Date.now(); if (Date.now() - offSince > 800) turnFired = false; } else offSince = 0;
      if (!inFlight && !on) $('status').textContent = `👀 j'attends ton tour · ${costTxt()}`;
    }
  }
  requestAnimationFrame(loop);
}

// Convertit un point touché à l'écran en pixels de la vidéo
function toVideo(cx, cy) {
  const v = $('video'), vr = v.getBoundingClientRect(), k0 = fitK(v, vr);
  return { x: (cx - vr.left - (vr.width - v.videoWidth * k0) / 2) / k0, y: (cy - vr.top - (vr.height - v.videoHeight * k0) / 2) / k0 };
}
// Petit échantillon de couleurs autour d'un point (pour reconnaître « c'est mon tour »)
function patch(x, y) {
  const v = $('video'), r = Math.max(12, v.videoWidth * 0.03), c = document.createElement('canvas'); c.width = c.height = 8;
  c.getContext('2d').drawImage(v, x - r, y - r, 2 * r, 2 * r, 0, 0, 8, 8);
  const d = c.getContext('2d').getImageData(0, 0, 8, 8).data, out = []; for (let i = 0; i < d.length; i += 4) out.push(d[i], d[i + 1], d[i + 2]); return out;
}
function setupTrigger() {
  $('calib').hidden = !(cfg.trigger === 'tour' && !turnRef);
  $('status').textContent = cfg.trigger === 'manuel' ? '👆 touche l\'écran quand c\'est ton tour' : cfg.trigger === 'tour' ? (turnRef ? '👀 j\'attends ton tour' : '') : '';
}
$('vidPane').addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  if (cfg.trigger === 'tour' && (!turnRef || calibrating)) {
    const p = toVideo(e.clientX, e.clientY);
    turnRef = { ...p, sample: patch(p.x, p.y) }; turnFired = true; calibrating = false;
    $('calib').hidden = true; shoot(true, true); // c'est ton tour en ce moment : on analyse tout de suite
  } else if (cfg.trigger === 'manuel') shoot(true, true);
});
$('recalib').onclick = () => { calibrating = true; turnRef = null; $('calib').hidden = false; };

// Zone utile = le rectangle pointillé affiché à l'écran, converti en pixels de la vidéo
// (la vidéo est affichée en "cover", donc rognée sur les bords).
function fitK(v, vr) { return getComputedStyle(v).objectFit === 'contain' ? Math.min(vr.width / v.videoWidth, vr.height / v.videoHeight) : Math.max(vr.width / v.videoWidth, vr.height / v.videoHeight); }
function crop(max) {
  const v = $('video'), vr = v.getBoundingClientRect(), fr = $('frame').getBoundingClientRect();
  const k0 = fitK(v, vr);
  const ox = (vr.width - v.videoWidth * k0) / 2, oy = (vr.height - v.videoHeight * k0) / 2;
  const sx = Math.max(0, (fr.left - vr.left - ox) / k0), sy = Math.max(0, (fr.top - vr.top - oy) / k0);
  const ex = (fr.right - vr.left - ox) / k0, ey = (fr.bottom - vr.top - oy) / k0;
  const sw = Math.min(v.videoWidth, ex) - sx, sh = Math.min(v.videoHeight, ey) - sy;
  const k = Math.min(1, max / Math.max(sw, sh)), c = document.createElement('canvas');
  c.width = Math.round(sw * k); c.height = Math.round(sh * k);
  c.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return c;
}
function thumb() { const c = crop(48); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const g = []; for (let i = 0; i < d.length; i += 4) g.push((d[i] + d[i + 1] + d[i + 2]) / 3); return g; }
function diff(a, b) { if (a.length !== b.length) return 999; let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; }
// Affiche tes 2 cartes (et le board) lues sur la photo
function showHand(r) {
  if (!r.table_visible) return;
  const hc = r.hero_cards.map(parseCard).filter(Boolean), bd = r.board.map(parseCard).filter(Boolean);
  if (hc.length) $('myCards').innerHTML = hc.map((c) => cardHTML(c, true)).join('');
  $('boardLine').innerHTML = bd.length ? bd.map((c) => cardHTML(c)).join('') : '<span class="note">pas encore de flop</span>';
}
// Adversaires déjà croisés présents à la table
function known(r) {
  const k = r.players.filter((p) => !p.is_hero).map((p) => profiles.known(p.name)).filter(Boolean);
  return k.length ? '<br>🧠 Reconnus : ' + k.map((p) => { const d = profiles.derived(p.name); return `<b>${d.name}</b> (${d.style.label}, ${d.hands} mains)`; }).join(', ') : '';
}
function grab() { return crop(800).toDataURL('image/jpeg', 0.65).split(',')[1]; } // plus petit = envoyé et lu plus vite

async function shoot(force = false, myTurn = false) {
  if (inFlight) return;
  inFlight = true; lastSent = Date.now();
  const t0 = performance.now(), shotAt = Date.now();
  const tick = setInterval(() => { $('status').textContent = `👁 lecture… ${((performance.now() - t0) / 1000).toFixed(1)} s`; }, 100);
  try {
    const r = await vision.read(grab());
    if (myTurn && r.table_visible) r.hero_to_act = true; // déclenché parce que c'est ton tour
    showHand(r);
    const ms = Math.round(performance.now() - t0);
    const state = tracker.update(r, shotAt);
    $('read').innerHTML = r.table_visible
      ? `Lu : ${r.hero_cards.join(' ') || '?'} | board ${r.board.join(' ') || '–'} | pot ${r.pot ?? '?'} | ${r.players.length} joueurs${r.hero_to_act ? ' | <b>à toi</b>' : ''}` + known(r)
      : 'Aucune table lisible : cadre mieux l\'écran';
    $('status').textContent = `✓ ${(ms / 1000).toFixed(1)} s · ${costTxt()}`;
    if (state) {
      const key = `${tracker.hand?.key}|${state.street}|${state.currentBet}|${state.pot}`;
      if (force || key !== lastAdviceKey) {
        lastAdviceKey = key;
        const t1 = performance.now();
        const a = advise({ ...state, tournament: cfg.tournoi }, profiles, { iters: 1200 });
        const calc = performance.now() - t1, total = performance.now() - t0 + (myTurn && cfg.trigger === 'tour' ? 350 : 0);
        $('advice').innerHTML = adviceHTML(a, { compact: true }) +
          `<p class="speed ${total > 5000 ? 'slow' : ''}">⚡ conseil en <b>${(total / 1000).toFixed(1)} s</b> (lecture ${vision.local ? 'ordi' : 'IA'} ${(ms / 1000).toFixed(1)} s · calcul ${(calc / 1000).toFixed(2)} s)</p>`;
        $('advice').hidden = false;
        if (cfg.voice && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(a.label.replace('(call)', '').replace('(parole)', '')), { lang: 'fr-FR' })); }
      }
    } else if (myTurn || force) {
      $('advice').innerHTML = `<div class="adv-action" style="background:#8e9bae">❓ Pas de conseil</div><p class="adv-why">${!r.table_visible ? 'Je ne vois pas de table : cadre mieux l\'écran.' : 'Raison : ' + (tracker.lastReason || 'lecture incomplète') + '.'}</p>`;
      $('advice').hidden = false;
    } else if (r.table_visible && !r.hero_to_act) {
      $('advice').innerHTML = '<div class="adv-action" style="background:#2a3546">⏳ Pas ton tour</div>';
    }
  } catch (e) { $('status').textContent = '⚠ ' + describeError(e); }
  finally { clearInterval(tick); inFlight = false; }
}

// ---- Mode photo : l'appareil photo natif de l'iPhone (marche même quand la vidéo est bloquée) ----
let photoVision = null, photoTracker = null;
$('photoBtn').onclick = () => { saveCfg(); { const m = needSetup(); if (m) return showErr(m); } photoVision = null; $('photoInput').click(); };
$('photoInput').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  photoVision ||= makeVision(); photoTracker ||= new Tracker(profiles, cfg.pseudo);
  $('photoOut').innerHTML = '👁 Lecture de la photo…';
  try {
    const img = await createImageBitmap(f);
    const k = Math.min(1, 1000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const t0 = performance.now();
    const r = await photoVision.read(c.toDataURL('image/jpeg', 0.75).split(',')[1]);
    if (!r.table_visible) { $('photoOut').innerHTML = 'Aucune table lisible : reprends la photo plus près et bien en face.'; return; }
    r.hero_to_act = true; // en mode photo, on photographie quand c'est à nous
    const state = photoTracker.update(r);
    const head = `<p class="note">Lu en ${((performance.now() - t0) / 1000).toFixed(1)} s : ${r.hero_cards.join(' ') || '?'} | board ${r.board.join(' ') || '–'} | pot ${r.pot ?? '?'} | ${r.players.length} joueurs · coût total ≈ ${(photoVision.spent * 100).toFixed(2)} centime(s)</p>`;
    $('photoOut').innerHTML = head + (state ? adviceHTML(advise({ ...state, tournament: cfg.tournoi }, profiles)) : '<p>Je ne vois pas tes 2 cartes ou aucun adversaire : reprends la photo.</p>');
  } catch (err) { $('photoOut').innerHTML = '⚠ ' + describeError(err); }
};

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
