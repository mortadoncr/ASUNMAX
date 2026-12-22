// Entraîneur : compare ton coup à celui du moteur, chiffre l'erreur en BB et garde le bilan.
const KEY = 'poker-ia-bilan', MAX = 600;
export const kind = (a) => (a === 'bet' || a === 'allin' ? 'raise' : a);
const SPOT = { preflop: 'Avant le flop', flop: 'Flop', turn: 'Turn', river: 'Rivière' };
const nb = (x) => `${x.toLocaleString('fr-FR', { maximumFractionDigits: x < 10 ? 1 : 0 })} BB`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// a = conseil du moteur (calculé AVANT ton coup), rec = ton action telle que la table l'a enregistrée
export function grade(a, rec, { bb, street, pot }) {
  const mine = kind(rec.action), best = a.kind, evMine = a.evOf(mine, rec.amount), evBest = a.evOf(best, a.amount);
  let cost = evMine == null || evBest == null ? null : Math.max(0, evBest - evMine) / bb;
  if (mine === best && mine !== 'raise') cost = 0;
  let level;
  if (cost == null) { // avant le flop, une relance n'est pas chiffrée : on compare seulement les choix
    if (mine !== best) level = 'autre';
    else { const r = rec.amount / Math.max(1, a.amount); level = r > 0.6 && r < 1.7 || rec.allIn && a.action === 'allin' ? 'bon' : 'taille'; }
  } else level = cost <= Math.max(0.15, 0.02 * pot / bb) ? 'bon' : cost < 1 ? 'petite' : cost < 4 ? 'erreur' : 'grosse';
  return { level, cost, mine, best, street };
}
export const TITLE = { bon: 'Bon coup', petite: 'Petite erreur', erreur: 'Erreur', grosse: 'Grosse erreur', autre: 'Autre choix que le moteur', taille: 'Bonne idée, taille à revoir' };

export class Trainer {
  constructor() { try { this.list = JSON.parse(globalThis.localStorage?.getItem(KEY) || '[]'); } catch { this.list = []; } this.from = this.list.length; }
  add(x) { this.list.push(x); if (this.list.length > MAX) { this.list.shift(); this.from = Math.max(0, this.from - 1); } try { globalThis.localStorage?.setItem(KEY, JSON.stringify(this.list)); } catch {} }
  reset() { this.list = []; this.from = 0; try { globalThis.localStorage?.removeItem(KEY); } catch {} }

  feedback(g, a, played) {
    return `<div class="verdict v-${g.level}"><b>${TITLE[g.level]}</b>${g.cost > 0 && g.level !== 'bon' ? `<span>environ −${nb(g.cost)}</span>` : ''}</div>
      <p><b>Toi :</b> ${esc(played)}<br><b>Moteur :</b> ${esc(a.label)}</p><p>${esc(a.why)}</p><p class="lesson">${esc(a.lesson)}</p>`;
  }
  report() {
    const make = (l) => {
      if (!l.length) return '<p>Aucun coup enregistré.</p>';
      const lost = l.reduce((s, x) => s + (x.level === 'bon' ? 0 : x.cost || 0), 0), good = l.filter((x) => x.level === 'bon').length;
      const rows = Object.keys(SPOT).map((k) => { const q = l.filter((x) => x.street === k); return q.length ? `<tr><td>${SPOT[k]}</td><td>${q.length}</td><td>${Math.round(q.filter((x) => x.level === 'bon').length / q.length * 100)} %</td><td>${nb(q.reduce((s, x) => s + (x.level === 'bon' ? 0 : x.cost || 0), 0))}</td></tr>` : ''; }).join('');
      const habits = {}; for (const x of l) if (x.level !== 'bon' && x.mine !== x.best) { const h = (habits[`${x.mine}>${x.best}`] ||= { n: 0, c: 0 }); h.n++; h.c += x.cost || 0; }
      const V = { fold: 'te coucher', check: 'checker', call: 'suivre', raise: 'miser ou relancer' };
      const top = Object.entries(habits).filter(([, h]) => h.n >= 3).sort((p, q) => q[1].n - p[1].n).slice(0, 3);
      const worst = l.filter((x) => x.cost > 0 && x.level !== 'bon').sort((p, q) => q.cost - p.cost).slice(0, 5);
      return `<p class="sum"><b>${good}</b> bons coups sur <b>${l.length}</b> (${Math.round(good / l.length * 100)} %), erreurs chiffrées : <b>${nb(lost)}</b></p>
        <table class="stats"><tr><th>Moment</th><th>Coups</th><th>Bons</th><th>Perdu</th></tr>${rows}</table>
        ${top.length ? `<h3>À travailler</h3><ul>${top.map(([k, h]) => { const [m, b] = k.split('>'); return `<li>${h.n} fois, tu as choisi de ${V[m]} quand le moteur préférait ${V[b]}.</li>`; }).join('')}</ul>` : ''}
        ${worst.length ? `<h3>Tes coups les plus chers</h3>${worst.map((x) => `<p class="worst"><b>−${nb(x.cost)}</b> ${SPOT[x.street]}, ${esc(x.cards)}${x.board ? ` sur ${esc(x.board)}` : ''} : tu as joué ${esc(x.played)}, le moteur préférait ${esc(x.label)}.</p>`).join('')}` : ''}`;
    };
    const now = this.list.slice(this.from), old = this.list.length > now.length;
    return `<h2>Cette partie</h2>${make(now)}${old ? `<h2>Tes ${this.list.length} derniers coups</h2>${make(this.list)}` : ''}
      <p class="note">Les pertes sont des estimations du moteur, pas une vérité absolue. Avant le flop, les relances ne sont pas chiffrées.</p>`;
  }
}
