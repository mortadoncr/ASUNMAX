import { Vision, LocalVision, describeError } from './vision.js';
import { Tracker } from './tracker.js';
import { HistoryBook } from './history.js';
import { Profiles } from '../engine/profiles.js';
import { advise } from '../engine/advisor.js';
import { parseCard } from '../engine/cards.js';
import { adviceHTML, cardHTML, esc } from '../ui/render.js';
import { portrait } from '../engine/profiles.js';

const $ = (id) => document.getElementById(id);
const profiles = new Profiles('poker-ia-coach');
navigator.storage?.persist?.().catch(() => {});
if ((navigator.standalone || matchMedia('(display-mode: standalone)').matches) && !location.pathname.endsWith('app.html')) $('standaloneWarn').hidden = false;
const cfg = JSON.parse(localStorage.getItem('poker-ia-coach-cfg') || '{}');
['provider', 'ollamaUrl', 'ollamaModel', 'apiKey', 'pseudo', 'interval', 'voice', 'tournoi', 'trigger', 'history'].forEach((k) => { const el = $(k); if (el && cfg[k] != null) el.type === 'checkbox' ? (el.checked = cfg[k]) : (el.value = cfg[k]); });

let history = null, histBusy = false, vision, tracker, stream, running = false, inFlight = false, lastShot = 0, lastAdviceKey = '', wakeLock = null;

// Qui lit l'image : Claude (payant, fiable) ou l'IA ouverte de ton ordinateur (gratuit)
const isLocal = () => cfg.provider === 'ollama';
const makeVision = () => (isLocal() ? new LocalVision({ url: cfg.ollamaUrl, model: cfg.ollamaModel }) : new Vision({ apiKey: cfg.apiKey }));
function needSetup() {
  if (isLocal()) return /^https:\/\//.test(cfg.ollamaUrl) ? null : 'Mets l\'adresse https du tunnel de ton ordinateur (voir le guide).';
  return cfg.apiKey ? null : 'Il faut une clé API Anthropic (console.anthropic.com).';
}
function showProvider() { const l = $('provider').value === 'ollama'; $('claudeBox').hidden = l; $('ollamaBox').hidden = !l; }
$('provider').onchange = showProvider; showProvider();
const showInterval = () => { $('interval').hidden = $('trigger').value !== 'continu'; }; $('trigger').onchange = showInterval; showInterval();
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
  Object.assign(cfg, { provider: $('provider').value, ollamaUrl: $('ollamaUrl').value.trim(), ollamaModel: $('ollamaModel').value.trim(), apiKey: $('apiKey').value.trim(), pseudo: $('pseudo').value.trim() || 'Moi', trigger: $('trigger').value, interval: Number($('interval').value), tournoi: $('tournoi').checked, history: $('history').checked, voice: $('voice').checked });
  localStorage.setItem('poker-ia-coach-cfg', JSON.stringify(cfg));
}

// ---- Logs de debug en direct (bouton 🐞) ----
const logLines = []; let dbgOn = false;
function log(msg, noisy = false) {
  const d = new Date(), t = d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0').slice(0, 1);
  logLines.push(`${t} ${msg}`); if (logLines.length > 200) logLines.shift();
  if (dbgOn) { const el = $('logBox'); el.textContent = logLines.slice(-60).join('\n'); el.scrollTop = el.scrollHeight; }
}
$('dbgBtn').onclick = () => { dbgOn = !dbgOn; $('logWrap').hidden = !dbgOn; $('dbgBtn').classList.toggle('active', dbgOn); log(dbgOn ? '🐞 logs affichés' : ''); };
$('logCopy').onclick = () => navigator.clipboard?.writeText(logLines.join('\n')).then(() => log('📋 logs copiés'), () => {});
// Affiche toute erreur à l'écran (sinon, sur iPhone, un bouton « ne fait rien » sans explication)
const showErr = (msg) => { log('⚠ ' + msg); const b = $('errBox'); b.textContent = '⚠ ' + msg; b.hidden = false; if (!$('live').hidden) $('status').textContent = '⚠ ' + msg; };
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
    tracker = new Tracker(profiles, cfg.pseudo); tracker.record = !cfg.history;
    history = new HistoryBook(profiles);
    running = true; setupTrigger(); log(`🎥 caméra ${$('video').videoWidth}×${$('video').videoHeight} · lecture : ${isLocal() ? 'ordi ' + cfg.ollamaModel : 'Claude'} · mode : ${cfg.trigger}`);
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
// ---- Onglet Adversaires : liste à gauche, fiche détaillée à droite ----
let oppSel = null;
const pct = (x) => (x == null ? '–' : Math.round(x * 100) + ' %');
const ago = (t) => { if (!t) return '–'; const m = (Date.now() - t) / 60000; return m < 60 ? `il y a ${Math.max(1, Math.round(m))} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : new Date(t).toLocaleDateString('fr-FR'); };
const isMe = (n) => cfg.pseudo && n.toLowerCase().replace(/\W/g, '') === cfg.pseudo.toLowerCase().replace(/\W/g, '');
const ACT = { fold: 'couché', check: 'parole', call: 'suit', bet: 'mise', raise: 'relance' }, STR = { p: 'préflop', f: 'flop', t: 'turn', r: 'river' };
function oppList() { return profiles.all().filter((d) => !isMe(d.name)).sort((a, b) => b.lastSeen - a.lastSeen); }
function renderOpp() {
  const list = oppList();
  $('oppItems').innerHTML = list.length ? list.map((d) => `<button class="oppItem ${d.name === oppSel ? 'sel' : ''}" data-n="${esc(d.name)}"><b>${esc(d.name)}</b><small>${esc(d.style.label)} · ${d.hands} mains · ${ago(d.lastSeen)}</small></button>`).join('')
    : '<p class="note">Aucun adversaire enregistré pour l\'instant. Ils apparaissent ici dès que la caméra lit leur pseudo.</p>';
  $('oppItems').querySelectorAll('.oppItem').forEach((b) => (b.onclick = () => { oppSel = b.dataset.n; renderOpp(); }));
  const d = list.find((x) => x.name === oppSel);
  if (!d) { $('oppDetail').innerHTML = '<p class="note">Touche un adversaire pour voir son profil, ses stats et ses derniers coups.</p>'; return; }
  const P = portrait(d), s = (x) => (x == null ? '–' : (x / 1000).toFixed(1) + ' s');
  const chips = [['Mains', d.hands], ['VPIP', pct(d.vpip)], ['PFR', pct(d.pfr)], ['3-bet', d.site ? d.site.threeBet + ' %' : '–'], ['Agressivité', d.af == null ? '–' : d.af.toFixed(1)],
    ['Couché / mise', pct(d.foldToBet)], ['Abattage', pct(d.wtsd)], ['Bluffs vus', pct(d.bluffRate)], ['Temps moyen', s(d.avgTime)], ['Résultat', d.net ? (d.net > 0 ? '+' : '') + d.net : '–']];
  const hands = d.log.slice().reverse().map((h) => {
    const acts = h.acts.map(([st, a, tc, t]) => `${STR[st] || st} : ${ACT[a] || a}${tc ? ' (face à ' + tc + ')' : ''}${t != null ? ' ' + String(t).replace('.', ',') + ' s' : ''}`).join(' · ') || 'aucune action vue';
    return `<div>${new Date(h.t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} — ${acts}${h.shown ? ' · <b>montre ' + h.shown.join(' ') + '</b>' : ''}${h.delta ? ` · <span class="${h.delta > 0 ? 'pos' : 'neg'}">${h.delta > 0 ? '+' : ''}${h.delta}</span>` : ''}</div>`;
  }).join('');
  $('oppDetail').innerHTML = `<h2>${esc(d.name)}<span class="badge">${esc(d.style.label)}</span></h2>
    <p class="note">Vu ${ago(d.lastSeen)} · ${d.ownHands} mains suivies par l'appli${d.site ? ` · ${d.site.hands} mains d'après le site` : ''} · fiabilité ${P.conf}</p>
    <div class="chips">${chips.map(([k, v]) => `<div class="chip"><b>${v}</b><span>${k}</span></div>`).join('')}</div>
    <div class="ai"><b>🧠 Profil IA</b><br>${P.lines.map(esc).join(' ')}<br><b>Comment le battre :</b><ul>${P.plan.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
    <h3 style="margin:.6em 0 .2em;font-size:.95rem">🃏 Derniers coups (${d.log.length})</h3><div class="hands">${hands || '<p class="note">Pas encore de main complète enregistrée.</p>'}</div>`;
}
function openOpp() { const l = oppList(); if (!oppSel && l[0]) oppSel = l[0].name; renderOpp(); $('opp').hidden = false; }
$('statsBtn').onclick = openOpp; $('oppBtn').onclick = openOpp; $('oppClose').onclick = () => { $('opp').hidden = true; countOpp(); };
function countOpp() { const n = oppList().length; $('oppCount').textContent = n ? `(${n})` : ''; } countOpp();
$('exportStats').onclick = () => {
  const blob = new Blob([profiles.export()], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `poker-ia-profils-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('importStats').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const n = profiles.import(await f.text()); alert(`${n} profils importés`); renderOpp(); }
  catch { alert('Fichier invalide'); }
  e.target.value = '';
};
$('resetStats').onclick = () => { if (confirm('Effacer tous les adversaires enregistrés ?')) { profiles.reset(); oppSel = null; renderOpp(); } };

// Déclenchement des photos (c'est là que se joue le coût) :
//  - 'tour'    : on surveille en local la zone qui s'allume quand c'est à toi, 1 photo par tour (le moins cher)
//  - 'manuel'  : 1 photo quand tu touches l'écran
//  - 'continu' : photo dès que l'écran change (mesure les temps de réflexion, plus cher)
let lastThumb = null, lastSent = 0, skipped = 0, turnRef = null, turnFired = false, offSince = 0, calibrating = false;
function costTxt() { return `${vision.calls} photo${vision.calls > 1 ? 's' : ''} · ${vision.local ? '💻 gratuit' : (vision.spent * 100).toFixed(2).replace('.', ',') + ' c$'}`; }
function loop() {
  if (!running) return;
  if (!inFlight && Date.now() - lastShot >= (cfg.trigger === 'continu' ? cfg.interval : 200)) {
    lastShot = Date.now();
    if (cfg.trigger === 'continu') {
      const th = thumb();
      if (!lastThumb || diff(th, lastThumb) > 6 || Date.now() - lastSent > 20000) { lastThumb = th; shoot(); }
      else { skipped++; $('status').textContent = `💤 ${costTxt()}`; }
    } else if (cfg.trigger === 'tour' && turnRef) {
      const on = turnState();
      if (on && !turnFired) { turnFired = true; setTimeout(() => shoot(true, true), 250); } // petit délai : l'écran finit de s'afficher
      if (!on) { if (!offSince) offSince = Date.now(); if (Date.now() - offSince > 700) turnFired = false; } else offSince = 0;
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
// « C'est mon tour ? » : on observe une BANDE large autour du point touché (tes boutons Fold/Call/Raise),
// en couleurs relatives (insensibles aux variations d'exposition de la caméra), et on la compare à
// deux références : la zone « allumée » (enregistrée quand tu as touché) et la zone « éteinte » (apprise toute seule).
function zone(x, y) {
  const v = $('video'), w = v.videoWidth * 0.30, h = v.videoHeight * 0.10, c = document.createElement('canvas'); c.width = 12; c.height = 4;
  const g = c.getContext('2d'); g.drawImage(v, x - w / 2, y - h / 2, w, h, 0, 0, 12, 4);
  const d = g.getImageData(0, 0, 12, 4).data; let m = 0; for (let i = 0; i < d.length; i += 4) m += d[i] + d[i + 1] + d[i + 2];
  m = m / (d.length / 4) / 3 + 1; const out = [];
  for (let i = 0; i < d.length; i += 4) { const L = (d[i] + d[i + 1] + d[i + 2]) / 3; out.push(L, (d[i] - d[i + 1]) * 1.5, (d[i + 2] - d[i + 1]) * 1.5, L / m * 60); }
  return out;
}
const mix = (a, b, k) => a.map((x, i) => x * (1 - k) + b[i] * k);
let offRef = null, onStreak = 0, lastOn = null, lastZoneLog = 0;
function turnState() {
  const cur = zone(turnRef.x, turnRef.y), dOn = diff(cur, turnRef.sample), dOff = offRef ? diff(cur, offRef) : null;
  let on;
  if (offRef) on = dOn < dOff * 0.75;
  else { on = dOn < 20; if (dOn > 28) { offRef = cur; log('📚 état « éteint » appris'); } } // première fois que la zone change franchement = état « éteint »
  // s'adapte doucement aux petits mouvements / changements de lumière
  if (on) turnRef.sample = mix(turnRef.sample, cur, 0.05); else if (offRef) offRef = mix(offRef, cur, 0.05);
  onStreak = on ? onStreak + 1 : 0;
  if (on !== lastOn) { log(on ? `🟢 zone allumée (ressemblance ${Math.round(100 * (dOff ?? 40) / (dOn + (dOff ?? 40) + 1e-6))} %)` : '⚫ zone éteinte'); lastOn = on; }
  if (dbgOn && Date.now() - lastZoneLog > 1500) { lastZoneLog = Date.now(); log(`· zone : écart allumé ${dOn.toFixed(0)} / éteint ${dOff == null ? 'pas encore appris' : dOff.toFixed(0)}`, true); }
  const m = $('turnMark'); m.classList.toggle('on', on);
  const sim = offRef ? Math.round(100 * dOff / (dOn + dOff + 1e-6)) : Math.max(0, Math.round(100 - dOn * 2));
  m.dataset.sim = sim + ' %';
  return onStreak >= 2; // 2 lectures de suite (0,4 s) pour éviter les faux départs
}
// Affiche sur la vidéo la bande surveillée (verte = c'est ton tour)
function placeMark() {
  const m = $('turnMark'); if (!turnRef) { m.hidden = true; return; }
  const v = $('video'), vr = v.getBoundingClientRect(), pr = $('vidPane').getBoundingClientRect(), k0 = fitK(v, vr);
  const ox = vr.left - pr.left + (vr.width - v.videoWidth * k0) / 2, oy = vr.top - pr.top + (vr.height - v.videoHeight * k0) / 2;
  const w = v.videoWidth * 0.30 * k0, h = v.videoHeight * 0.10 * k0;
  Object.assign(m.style, { left: ox + turnRef.x * k0 - w / 2 + 'px', top: oy + turnRef.y * k0 - h / 2 + 'px', width: w + 'px', height: h + 'px' });
  m.hidden = false;
}
addEventListener('resize', () => setTimeout(placeMark, 300));
function setupTrigger() {
  $('calib').hidden = !(cfg.trigger === 'tour' && !turnRef);
  $('status').textContent = cfg.trigger === 'manuel' ? '👆 touche l\'écran quand c\'est ton tour' : cfg.trigger === 'tour' ? (turnRef ? '👀 j\'attends ton tour' : '') : '';
}
// Sur iPhone, Safari n'envoie pas toujours « click » quand on touche une vidéo : on écoute le toucher lui-même.
let lastTap = 0;
function onTap(e) {
  if (e.target.closest('button, #logWrap')) return;
  if (Date.now() - lastTap < 400) return; lastTap = Date.now();
  const pt = e.changedTouches?.[0] || e;
  flash(pt.clientX, pt.clientY);
  log(`👆 toucher reçu (${cfg.trigger})`);
  if (cfg.trigger === 'tour' && (!turnRef || calibrating)) {
    if (!e.target.closest('#vidPane')) { $('status').textContent = '📍 touche la zone sur l\'image de GAUCHE'; return; }
    const p = toVideo(pt.clientX, pt.clientY); log(`📍 zone « mon tour » réglée en ${Math.round(p.x)},${Math.round(p.y)}`);
    turnRef = { ...p, sample: zone(p.x, p.y) }; offRef = null; onStreak = 2; turnFired = true; calibrating = false;
    $('calib').hidden = true; placeMark(); shoot(true, true, true); // c'est ton tour en ce moment : on analyse tout de suite
  } else if (cfg.trigger === 'manuel') {
    if (inFlight) { $('status').textContent = '⏳ lecture déjà en cours…'; return; }
    shoot(true, true);
  }
}
function flash(x, y) {
  const f = document.createElement('div'); f.className = 'tapFx'; f.style.left = x + 'px'; f.style.top = y + 'px';
  document.body.appendChild(f); setTimeout(() => f.remove(), 600);
}
$('vidPane').addEventListener('touchend', onTap, { passive: true });
$('vidPane').addEventListener('click', onTap);
// En mode « je touche l'écran », toucher le panneau de droite marche aussi
$('advice').addEventListener('touchend', (e) => { if (cfg.trigger === 'manuel') onTap(e); }, { passive: true });
$('advice').addEventListener('click', (e) => { if (cfg.trigger === 'manuel') onTap(e); });
const calibHTML = $('calib').innerHTML;
$('recalib').onclick = () => { $('calib').innerHTML = calibHTML; calibrating = true; turnRef = null; offRef = null; placeMark(); $('calib').hidden = false; };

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
// Lecture du panneau HISTORY (image plus détaillée, car le texte y est petit)
async function readHistory() {
  if (histBusy || !history) return; histBusy = true;
  const t0 = performance.now();
  try {
    const res = await vision.readHistory(crop(1280).toDataURL('image/jpeg', 0.7).split(',')[1]);
    const done = history.ingest(res.hs);
    log(`📜 historique lu en ${((performance.now() - t0) / 1000).toFixed(1)} s : ${res.hs.length} main(s) visible(s)` + (done.length ? `, ${done.length} enregistrée(s) (${done.map((d) => d.actions + ' actions').join(', ')})` : ', rien de nouveau'));
    if (!res.hs.length) log('⚠ panneau HISTORY non vu : il doit être dans le cadre pointillé');
  } catch (e) { log('⚠ historique : ' + describeError(e)); }
  finally { histBusy = false; }
}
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

async function shoot(force = false, myTurn = false, calib = false) {
  if (inFlight) return;
  inFlight = true; lastSent = Date.now();
  $('status').textContent = '📸 photo prise, lecture…';
  if (myTurn) $('advice').innerHTML = '<div class="adv-action" style="background:#2a3546">👁 Je regarde la table…</div>';
  const t0 = performance.now(), shotAt = Date.now();
  const tick = setInterval(() => { $('status').textContent = `👁 lecture… ${((performance.now() - t0) / 1000).toFixed(1)} s`; }, 100);
  try {
    log(`📤 photo envoyée (${calib ? 'réglage' : myTurn ? 'ton tour détecté' : force ? 'manuel' : 'écran changé'})`);
    if (cfg.history) readHistory(); // en parallèle : ne ralentit pas le conseil
    const r = await vision.read(grab());
    log(`📥 lu en ${((performance.now() - t0) / 1000).toFixed(1)} s : ${r.table_visible ? `cartes ${r.hero_cards.join(' ') || '?'} · board ${r.board.join(' ') || '–'} · pot ${r.pot ?? '?'} · à payer ${r.to_call ?? '–'} · à moi ${r.hero_to_act ? 'oui' : 'non'} · joueurs ${r.players.map((p) => p.name + (p.is_hero ? '*' : '') + (p.to_act ? '→' : '')).join(', ')}` : 'pas de table lisible'}`);
    if (calib && r.table_visible && !r.hero_to_act && r.to_call == null) { log('⚠ au réglage, l\'IA ne voit pas tes boutons'); $('calib').hidden = false; $('calib').innerHTML = '⚠ L\'IA ne voit pas tes boutons d\'action sur cette photo. Si ce n\'était pas ton tour, appuie sur 📍 et <b>retouche la zone quand Fold / Call / Raise sont affichés</b>.'; }
    for (const pl of r.players) if (pl.hud && !pl.is_hero && pl.name && pl.name !== cfg.pseudo) profiles.siteHud(pl.name, pl.hud);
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
        $('advice').hidden = false; log(`🎯 conseil : ${a.label} (equity ${Math.round(a.equity * 100)} %, calcul ${Math.round(calc)} ms)`);
        if (cfg.voice && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(a.label.replace('(call)', '').replace('(parole)', '')), { lang: 'fr-FR' })); }
      }
    } else if (myTurn || force) {
      log('❓ pas de conseil : ' + (tracker.lastReason || 'lecture incomplète'));
      $('advice').innerHTML = `<div class="adv-action" style="background:#8e9bae">❓ Pas de conseil</div><p class="adv-why">${!r.table_visible ? 'Je ne vois pas de table : cadre mieux l\'écran.' : 'Raison : ' + (tracker.lastReason || 'lecture incomplète') + '.'}</p>`;
      $('advice').hidden = false;
    } else if (r.table_visible && !r.hero_to_act) {
      $('advice').innerHTML = '<div class="adv-action" style="background:#2a3546">⏳ Pas ton tour</div>';
    }
  } catch (e) { $('status').textContent = '⚠ ' + describeError(e); log('⚠ erreur : ' + describeError(e)); }
  finally { clearInterval(tick); inFlight = false; }
}



// Retire le bandeau « Powered by Netlify » ajouté par l'hébergeur (il gêne en paysage)
const OURS = new Set(['setup', 'live', 'opp', 'rotate']);
function killBadge() {
  for (const el of document.body.children) {
    if (OURS.has(el.id) || el.tagName === 'SCRIPT' || el.classList.contains('tapFx')) continue;
    if (/netlify/i.test((el.textContent || '') + (el.outerHTML || '').slice(0, 2000))) { el.remove(); log('🧹 bandeau Netlify retiré'); }
  }
}
new MutationObserver(killBadge).observe(document.body, { childList: true }); killBadge();
