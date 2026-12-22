// Lecture de l'écran filmé : une photo -> l'état de la table en JSON, via Claude (vision).
// Le LLM ne fait QUE lire l'image ; la décision est calculée localement par le moteur (advisor.js).
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';

// Modèle le moins cher (vision incluse) : 0,10 $ / M tokens en entrée, 0,50 $ / M en sortie.
export const MODEL = 'claude-haiku-5-5';
const PRICE_IN = 0.10 / 1e6, PRICE_OUT = 0.50 / 1e6;

// Schéma COMPACT : des clés d'une ou deux lettres = beaucoup moins de texte à générer = réponse plus rapide.
// (La vitesse dépend surtout du nombre de caractères que le modèle écrit.)
const num = { type: ['number', 'null'] };
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['v', 'u', 'h', 'b', 'pot', 'bb', 'tc', 'me', 'p'],
  properties: {
    v: { type: 'boolean', description: 'une table de poker est lisible' },
    u: { type: 'boolean', description: 'les montants sont affichés en BB (grosses blindes), ex « 13.2 BB »' },
    h: { type: 'array', items: { type: 'string' }, description: 'les 2 cartes face visible du joueur de l\'écran, ex "Ah","Td","7c" (T=10 ; s pique, h cœur, d carreau, c trèfle)' },
    b: { type: 'array', items: { type: 'string' }, description: 'cartes communes au centre' },
    pot: { ...num, description: 'pot total affiché' },
    bb: { ...num, description: 'grosse blinde si affichée' },
    tc: { ...num, description: 'montant sur le bouton Suivre/Call, 0 si Check, null si pas de bouton' },
    me: { type: 'boolean', description: 'c\'est au joueur de l\'écran de jouer' },
    p: {
      type: 'array', description: 'joueurs à la table',
      items: {
        type: 'object', additionalProperties: false,
        required: ['n', 'me', 's', 'b', 'st', 't', 'sc', 'hu'],
        properties: {
          n: { type: 'string', description: 'pseudo exact' },
          me: { type: 'boolean', description: 'c\'est le joueur de l\'écran' },
          s: { ...num, description: 'tapis' },
          b: { ...num, description: 'mise posée devant lui ce tour (0 si aucune)' },
          st: { type: 'string', enum: ['a', 'f', 'i', 'o'], description: 'a=actif f=couché i=tapis o=éliminé' },
          t: { type: 'boolean', description: 'c\'est à lui de parler' },
          sc: { type: 'array', items: { type: 'string' }, description: 'cartes retournées visibles (showdown), sinon []' },
          hu: { type: 'array', items: { type: 'number' }, description: 'stats affichées sous le pseudo « VPIP / PFR / 3bet  mains », ex [50,0,0,2], sinon []' },
        },
      },
    },
  },
};
const ST = { a: 'active', f: 'folded', i: 'allin', o: 'out' };
// Remet la réponse compacte au format lisible utilisé par le reste de l'appli
function expand(c) {
  return { table_visible: c.v, in_bb: !!c.u, hand_label: null, hero_cards: c.h || [], board: c.b || [], pot: c.pot, big_blind: c.u ? 1 : c.bb, to_call: c.tc, hero_to_act: c.me,
    players: (c.p || []).map((x) => ({ name: x.n, is_hero: x.me, stack: x.s, bet: x.b, status: ST[x.st] || 'active', to_act: x.t, last_action: null, shown_cards: x.sc || [],
      hud: Array.isArray(x.hu) && x.hu.length >= 4 ? { vpip: x.hu[0], pfr: x.hu[1], threeBet: x.hu[2], hands: x.hu[3] } : null })) };
}

const SYSTEM = `Tu lis des photos d'un écran de poker Texas Hold'em prises avec un téléphone (reflets, angle, flou possibles).
Retranscris uniquement ce qui est visible. Si une valeur est illisible, mets null (ou [] pour les cartes) plutôt que de deviner.
Sous chaque pseudo, certains sites (ex. Winamax) affichent un tapis en BB et des stats « VPIP / PFR / 3bet » suivies du nombre de mains : recopie-les.
Les cartes s'écrivent rang + couleur : 2-9, T (10), J, Q, K, A puis s (♠), h (♥), d (♦), c (♣). Le Valet = J, la Dame = Q, le Roi = K.`;

export class Vision {
  constructor({ apiKey }) {
    // Clé API stockée uniquement sur ce téléphone ; les requêtes partent directement vers l'API Anthropic.
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    this.spent = 0; this.calls = 0; // coût cumulé en dollars
  }
  async read(jpegBase64) {
    const res = await this.client.messages.parse({
      model: MODEL,
      max_tokens: 800,
      // Lire une image ne demande pas de réflexion : on la coupe pour répondre plus vite
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: jsonSchemaOutputFormat(SCHEMA) },
      system: SYSTEM,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: 'Table ?' },
      ] }],
    });
    this.calls++;
    this.spent += res.usage.input_tokens * PRICE_IN + res.usage.output_tokens * PRICE_OUT;
    if (res.stop_reason === 'refusal') throw new Error('Lecture refusée par le modèle');
    if (!res.parsed_output) throw new Error('Réponse illisible');
    return expand(res.parsed_output);
  }
}

// ---- Option 2 : IA ouverte sur TON ordinateur (Ollama), gratuite ----
// Les petits modèles ne lisent pas les descriptions du schéma : on explique les clés dans le prompt.
const LOCAL_SYSTEM = SYSTEM + `
Réponds UNIQUEMENT en JSON avec ces clés :
v = true si une table est lisible ; u = true si les montants sont en BB ; h = mes 2 cartes (joueur en bas de l'écran) ; b = cartes communes au centre ;
pot = pot total ; bb = grosse blinde ou null ; tc = montant sur le bouton Suivre/Call (0 si Check, null si aucun bouton) ;
me = true si c'est à moi de jouer (boutons d'action visibles) ;
p = liste des joueurs : n = pseudo exact, me = true si c'est moi, s = tapis, b = mise posée devant lui (0 si aucune),
st = "a" actif / "f" couché / "i" à tapis / "o" éliminé, t = true si c'est à lui de parler, sc = cartes retournées sinon [], hu = [VPIP, PFR, 3bet, mains] lus sous le pseudo sinon [].`;

export const DEFAULT_LOCAL_MODEL = 'qwen2.5vl:7b';

export class LocalVision {
  constructor({ url, model }) {
    this.url = (url || '').trim().replace(/\/+$/, '');
    this.model = (model || '').trim() || DEFAULT_LOCAL_MODEL;
    this.spent = 0; this.calls = 0; this.local = true; // gratuit
  }
  async read(jpegBase64) {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000);
    let r;
    try {
      r = await fetch(this.url + '/api/chat', {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model, stream: false, format: SCHEMA, keep_alive: '30m',
          options: { temperature: 0, num_predict: 600 },
          messages: [{ role: 'system', content: LOCAL_SYSTEM }, { role: 'user', content: 'Table ?', images: [jpegBase64] }],
        }),
      });
    } catch (e) {
      throw new Error(e.name === 'AbortError' ? 'Ton ordinateur met plus de 30 s : modèle trop lourd ou pas de carte graphique' : 'Ordinateur injoignable : vérifie que Ollama et le tunnel tournent, et l\'adresse');
    } finally { clearTimeout(to); }
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      if (r.status === 404 && /model/i.test(t)) throw new Error(`Modèle « ${this.model} » absent : lance « ollama pull ${this.model} » sur l'ordi`);
      if (r.status === 403) throw new Error('Ollama refuse la page : règle OLLAMA_ORIGINS (voir le guide)');
      throw new Error(`Ollama ${r.status} ${t.slice(0, 80)}`);
    }
    const j = await r.json();
    this.calls++;
    let c;
    try { c = JSON.parse(j.message?.content || ''); } catch { throw new Error('Réponse illisible du modèle local'); }
    return expand(c);
  }
  // Test rapide : l'ordinateur répond-il, et le modèle est-il installé ?
  async check() {
    let r;
    try { r = await fetch(this.url + '/api/tags'); } catch { throw new Error('Ordinateur injoignable (adresse du tunnel ? Ollama lancé ? OLLAMA_ORIGINS ?)'); }
    if (!r.ok) throw new Error('Ollama répond ' + r.status);
    const names = ((await r.json()).models || []).map((m) => m.name);
    const ok = names.some((n) => n === this.model || n === this.model + ':latest' || n.split(':')[0] === this.model);
    return { ok, names };
  }
}

export function describeError(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'Clé API invalide';
  if (e instanceof Anthropic.RateLimitError) return 'Trop de requêtes, ralentis l\'intervalle';
  if (e instanceof Anthropic.APIConnectionError) return 'Pas de connexion à l\'API';
  if (e instanceof Anthropic.APIError) return `Erreur API ${e.status}`;
  return e.message || String(e);
}
