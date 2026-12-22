// Rendu commun du conseil (utilisé par l'appli caméra et par la table)
import { SUIT_SYM, RANKS, SUITS } from '../engine/cards.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function cardHTML(c, big = false) {
  if (!c) return `<span class="card back${big ? ' big' : ''}"></span>`;
  const s = SUITS[c.s], r = RANKS[c.r - 2] === 'T' ? '10' : RANKS[c.r - 2];
  return `<span class="card s-${s} ${s === 'h' || s === 'd' ? 'red' : ''}${big ? ' big' : ''}" data-r="${r}">${r}<i>${SUIT_SYM[s]}</i></span>`;
}
const COLOR = { fold: '#e5484d', check: '#8e9bae', call: '#3e9bff', bet: '#30a46c', raise: '#30a46c', allin: '#f5a524' };
export function adviceHTML(a, { showLesson = true, compact = false } = {}) {
  if (compact) return `
  <div class="adv-action" style="background:${COLOR[a.action]}">${esc(a.label)}</div>
  <p class="adv-why">${esc(a.why)}</p>
  ${a.opponents.map((o) => (o.tell ? `<p class="adv-tell">${esc(o.tell)}</p>` : '')).join('')}
  <details class="adv-more"><summary>Détails : ${esc(a.handName)} · equity ${Math.round(a.equity * 100)} %</summary>
    <p class="adv-lesson">📚 ${esc(a.lesson)}</p><p class="adv-timing">⏱ ${esc(a.timing)}</p>
    ${a.opponents.map((o) => `<p class="adv-opps">${esc(o.text)}</p>`).join('')}</details>`;
  return `
  <div class="adv-action" style="background:${COLOR[a.action]}">${esc(a.label)}</div>
  <div class="adv-hand">${esc(a.handName)}</div>
  <div class="adv-eq"><div class="bar"><b style="width:${Math.round(a.equity * 100)}%"></b>${a.potOdds ? `<u style="left:${Math.round(a.potOdds * 100)}%"></u>` : ''}</div>
    <span>Equity ${Math.round(a.equity * 100)} %${a.potOdds ? ` · il faut ${Math.round(a.potOdds * 100)} %` : ''}</span></div>
  <p class="adv-why">${esc(a.why)}</p>
  ${a.opponents.map((o) => (o.tell ? `<p class="adv-tell">${esc(o.tell)}</p>` : '')).join('')}
  ${showLesson ? `<p class="adv-lesson">📚 ${esc(a.lesson)}</p>` : ''}
  <p class="adv-timing">⏱ ${esc(a.timing)}</p>
  <details class="adv-opps"><summary>Profils des adversaires</summary>${a.opponents.map((o) => `<p>${esc(o.text)}</p>`).join('')}</details>`;
}
export function statsTableHTML(list) {
  const p = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
  const s = (x) => (x == null ? '–' : `${(x / 1000).toFixed(1)}s`);
  return `<table class="stats"><tr><th>Pseudo</th><th>Mains</th><th>VPIP</th><th>PFR</th><th>AF</th><th>Couché/mise</th><th>Bluff montré</th><th>Temps</th><th>Style</th><th>Tell</th></tr>
  ${list.sort((a, b) => b.hands - a.hands).map((d) => `<tr><td>${esc(d.name)}</td><td>${d.hands}</td><td>${p(d.vpip)}</td><td>${p(d.pfr)}</td><td>${d.af == null ? '–' : d.af.toFixed(1)}</td><td>${p(d.foldToBet)}</td><td>${p(d.bluffRate)}</td><td>${s(d.avgTime)}</td><td>${esc(d.style.label)}</td><td>${esc(d.tell || '')}</td></tr>`).join('')}</table>
  <p class="legend">VPIP = % de mains jouées · PFR = % de relances avant le flop · AF = agressivité (mises+relances / suivis) · Tell = différence de temps de réflexion entre bluffs et grosses mains (détectée aux showdowns)</p>`;
}
export { esc };
