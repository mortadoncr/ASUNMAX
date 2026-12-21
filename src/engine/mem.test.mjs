import { Profiles } from './profiles.js';
const a = new Profiles();
a.recordHand({ players: [{ name: 'Max_42', delta: 50 }], actions: [{ name: 'Max_42', street: 'preflop', action: 'raise', toCall: 10, timeMs: 1000 }], sawFlop: [], board: [], showdown: [], winners: [] });
console.log('lu "max 42" ->', a.known('max 42')?.name, '| lu "Max_43" ->', a.known('Max_43')?.name, '| lu "Maxx_42" ->', a.known('Maxx_42')?.name, '| "Léa" vs "Lea" ->', (a.get('Léa'), a.resolve('Lea')));
const b = new Profiles(); b.import(a.export()); b.import(a.export());
console.log('import x2 hands =', b.derived('Max_42').hands, 'pfr =', b.derived('Max_42').pfr);
