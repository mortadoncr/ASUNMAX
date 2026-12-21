import { evaluate, describe } from './evaluator.js';
import { parseCard } from './cards.js';
import { advise } from './advisor.js';
import { Profiles } from './profiles.js';
const C = (s) => s.split(' ').map(parseCard);
const t = (a, b) => console.log(describe(evaluate(C(a))), '>', describe(evaluate(C(b))), evaluate(C(a)) > evaluate(C(b)));
t('Ah Kh Qh Jh Th 2c 3d', 'As Ad Ac Ah Kd 2c 3d');
t('5c 4d 3h 2s Ad Kc Kd', 'Kc Kd Ks 7h 8h 2c 3c');
t('9h 9d 9s 4c 4d 2s 3s', '2h 7h 9h Jh Qh As Ad');
t('As Ad Ks Kd 7c 6c 2h', 'As Ad Qs Qd Kc 6c 2h');
const pr = new Profiles();
const st = { board: C('Kd 7s 2c'), pot: 120, currentBet: 60, bb: 10,
  hero: { name: 'Moi', cards: C('Ah Kc'), stack: 900, roundBet: 0 },
  opponents: [{ name: 'Max', stack: 800, roundBet: 60, actions: [{ street: 'preflop', action: 'call' }, { street: 'flop', action: 'bet', timeMs: 1200 }] }] };
console.log(advise(st, pr));
st.hero.cards = C('8h 9h'); console.log(advise(st, pr).label);
