// Écran de l'appli iPhone : reçoit le code lu par la caméra, affiche le coup à jouer. Tout est calculé sur le téléphone.
import { restore, autosave, saveFile } from '../ui/backup.js';
import { Profiles, portrait } from '../engine/profiles.js';
import { RANKS, SUIT_SYM, SUITS } from '../engine/cards.js';
import { think } from '../brain/brain.js';
import { stateFor } from '../brain/state.js';
import { decode } from './code.js';
const $ = (id) => document.getElementById(id), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const profiles = new Profiles('poker-ia-table');
let last = '', seen = 0, doneHand = '', spoken = '', voice = false;
try { voice = localStorage.getItem('poker-ia-voix') === '1'; doneHand = localStorage.getItem('poker-ia-derniere-main') || ''; } catch {}
const card = (c) => { const r = RANKS[c.r - 2] === 'T' ? '10' : RANKS[c.r - 2], s = SUITS[c.s]; return `<div class="c ${s === 'c' ? 'k' : s}" data-r="${r}">${r}<i>${SUIT_SYM[s]}</i></div>`; };
const say = (t) => { if (voice && globalThis.speechSynthesis) { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = 'fr-FR'; u.rate = 1.1; speechSynthesis.speak(u); } };
const show = (cls, small, big, why, tell = '') => { $('act').className = cls; $('act').innerHTML = `${small ? `<small>${esc(small)}</small>` : ''}${esc(big)}`; $('why').textContent = why; $('tell').textContent = tell; };

globalThis.recevoir = (text) => {
  if (text === last) { seen = Date.now(); return true; }
  const x = decode(text); if (!x) return false; // tout autre code est ignoré
  last = text; seen = Date.now();
  const { table, me } = x, h = table.hand, bbs = (v) => `${(Math.round((v / table.bb) * 100) / 100).toLocaleString('fr-FR')} BB`;
  $('main').textContent = `Main n°${h.number}`; $('mes').innerHTML = me.cards.map(card).join(''); $('board').innerHTML = h.board.map(card).join('');
  $('infos').innerHTML = `Pot<br><b>${bbs(table.pot())}</b>`;
  if (h.ended) {
    if (doneHand !== x.key) { doneHand = x.key; profiles.recordHand(x.summary); try { localStorage.setItem('poker-ia-derniere-main', x.key); } catch {} autosave(); }
    show('', '', 'Main terminée', x.winners.map((w) => `${w.name} gagne ${bbs(w.amount)}.`).join(' ')); $('ms').textContent = '';
  } else if (!me.inHand || me.folded) show('', '', 'Couché', 'Attends la prochaine main.');
  else if (me.allIn) show('', '', 'À tapis', 'Plus rien à décider dans cette main.');
  else {
    const t0 = performance.now(), a = think(stateFor(table, me, { tournament: x.tournament }), profiles, { fmt: bbs });
    show(`a-${a.action}${x.myTurn ? '' : ' avance'}`, x.myTurn ? 'À toi de jouer' : 'En avance, si rien ne change', a.label, a.why, a.opponents.map((o) => o.tell).filter(Boolean).join(' '));
    $('ms').textContent = `Calculé en ${Math.max(1, Math.round(performance.now() - t0))} ms`;
    if (x.myTurn && spoken !== `${x.key}|${x.step}`) { spoken = `${x.key}|${x.step}`; say(a.label.toLowerCase().replace(/\(.*?\)/g, '').replace('bb', 'grosses blindes')); }
  }
  return true;
};
globalThis.cameraRefusee = () => show('', '', 'Caméra bloquée', 'Va dans Réglages, Poker Coach, puis active Appareil photo.');
setInterval(() => { const ok = Date.now() - seen < 1800; $('etat').className = ok ? 'vu' : ''; $('lien').textContent = ok ? 'Table lue' : last ? 'Table perdue, recadre' : 'Cherche la table'; }, 300);
const paint = () => { $('voix').className = voice ? '' : 'off'; $('voix').textContent = voice ? 'Voix activée' : 'Voix'; };
$('voix').onclick = () => { voice = !voice; try { localStorage.setItem('poker-ia-voix', voice ? '1' : '0'); } catch {} paint(); say('Voix activée'); }; paint();
$('joueurs').onclick = () => {
  $('liste').innerHTML = profiles.all().sort((a, b) => b.hands - a.hands).map((d) => { const p = portrait(d); return `<div class="j"><b>${esc(d.name)}</b> ${esc(d.style.label)}, ${d.hands} mains<br>${p.lines.map(esc).join(' ')}<br><b style="font-size:.88rem">Contre lui :</b> ${p.plan.map(esc).join(' ')}</div>`; }).join('') || '<p>Aucun adversaire enregistré. Les profils se remplissent à la fin de chaque main.</p>'; $('vue').hidden = false;
};
$('fermer').onclick = () => { $('vue').hidden = true; }; $('sauve').onclick = saveFile;
$('fichier').onchange = async () => { const f = $('fichier').files[0]; if (!f) return; try { restore(await f.text()); autosave(); location.reload(); } catch { $('liste').innerHTML = '<p>Ce fichier n\'est pas une sauvegarde lisible.</p>'; } };
