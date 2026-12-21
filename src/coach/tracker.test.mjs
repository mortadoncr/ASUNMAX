import { Tracker } from './tracker.js';
import { Profiles } from '../engine/profiles.js';
const pr = new Profiles(); const t = new Tracker(pr, 'Moi');
const P = (name, o = {}) => ({ name, is_hero: name === 'Moi', stack: 1000, bet: 0, status: 'active', to_act: false, last_action: null, shown_cards: [], ...o });
const R = (o) => ({ table_visible: true, hand_label: 'Main n°1', hero_cards: ['Ah', 'Kd'], board: [], pot: 15, big_blind: 10, to_call: null, hero_to_act: false, players: [], ...o });
t.update(R({ players: [P('Moi'), P('Max', { to_act: true, bet: 10 }), P('Lea', { bet: 5 })] }), 0);
t.update(R({ pot: 45, players: [P('Moi'), P('Max', { bet: 40, stack: 960 }), P('Lea', { bet: 5, to_act: true })] }), 1500);
const s = t.update(R({ pot: 45, to_call: 40, hero_to_act: true, players: [P('Moi', { to_act: true }), P('Max', { bet: 40, stack: 960 }), P('Lea', { status: 'folded', bet: 5 })] }), 4000);
console.log(JSON.stringify(t.hand.actions), '\nstate:', s && { pot: s.pot, currentBet: s.currentBet, opps: s.opponents.map((o) => o.name + ':' + o.actions.map((a) => a.action)) });
