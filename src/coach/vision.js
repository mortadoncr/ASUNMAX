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

// ---- Panneau HISTORY du site (toutes les actions de tous les joueurs, cartes montrées) ----
const HSCHEMA = {
  type: 'object', additionalProperties: false, required: ['hs'],
  properties: { hs: { type: 'array', description: 'mains visibles dans le panneau, de haut en bas', items: {
    type: 'object', additionalProperties: false, required: ['id', 'b', 'l'],
    properties: {
      id: { type: 'string', description: 'numéro de la main (texte après « Hand »), tel quel' },
      b: { type: 'array', items: { type: 'string' }, description: 'cartes du board visibles (flop, turn, river)' },
      l: { type: 'array', description: 'lignes d\'action dans l\'ordre', items: {
        type: 'object', additionalProperties: false, required: ['s', 'n', 'a', 'x', 'c'],
        properties: {
          s: { type: 'string', enum: ['p', 'f', 't', 'r', 'd'], description: 'p=préflop f=flop t=turn r=river d=showdown' },
          n: { type: 'string', description: 'pseudo' },
          a: { type: 'string', enum: ['sb', 'bb', 'fold', 'check', 'call', 'bet', 'raise', 'show', 'muck', 'win'] },
          x: { type: ['number', 'null'], description: 'montant en BB (pour raise : le total « to »)' },
          c: { type: 'array', items: { type: 'string' }, description: 'cartes montrées au showdown, sinon []' },
        } } },
    } } } },
};
const HIST_SYSTEM = `Tu lis le panneau « HISTORY » (historique des mains) visible sur une photo d'écran de poker. Ignore la table elle-même.
Pour chaque main visible (bloc « Hand <numéro> »), recopie chaque ligne d'action : Post small blind = sb, Post big blind = bb, Fold, Check, Calls = call, Bets = bet, Raises to = raise (x = le total), « (All-in) » garde le verbe, Shows/cartes montrées au SHOWDOWN = show avec c, Mucks = muck, WINS = win avec x.
Ignore « requests more time », le chat et « CARDS DEALT » (ce sont tes cartes). Si une main est coupée en haut du panneau, recopie seulement ce qui est visible. Si aucun panneau d'historique n'est visible, hs = [].
Cartes : rang 2-9, T, J, Q, K, A puis s (♠), h (♥), d (♦), c (♣).`;
const HIST_KEYS = `
JSON : hs = liste des mains ; id = numéro ; b = cartes du board ; l = lignes : s = rue (p/f/t/r/d), n = pseudo, a = action, x = montant en BB ou null, c = cartes montrées ou [].`;

export class Vision {
  constructor({ apiKey }) {
    // Clé API stockée uniquement sur ce téléphone ; les requêtes partent directement vers l'API Anthropic.
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    this.spent = 0; this.calls = 0; // coût cumulé en dollars
  }
  async read(jpegBase64) { return expand(await this.ask(jpegBase64, SYSTEM, SCHEMA, 'Table ?', 800)); }
  async readHistory(jpegBase64) { return await this.ask(jpegBase64, HIST_SYSTEM, HSCHEMA, 'Historique ?', 1500); }
  async ask(jpegBase64, system, schema, question, maxTokens) {
    const res = await this.client.messages.parse({
      model: MODEL,
      max_tokens: maxTokens,
      // Lire une image ne demande pas de réflexion : on la coupe pour répondre plus vite
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: jsonSchemaOutputFormat(schema) },
      system,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: question },
      ] }],
    });
    this.calls++;
    this.spent += res.usage.input_tokens * PRICE_IN + res.usage.output_tokens * PRICE_OUT;
    if (res.stop_reason === 'refusal') throw new Error('Lecture refusée par le modèle');
    if (!res.parsed_output) throw new Error('Réponse illisible');
    return res.parsed_output;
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
  async read(jpegBase64) { return expand(await this.ask(jpegBase64, LOCAL_SYSTEM, SCHEMA, 'Table ?', 600)); }
  async readHistory(jpegBase64) { return await this.ask(jpegBase64, HIST_SYSTEM + HIST_KEYS, HSCHEMA, 'Historique ?', 1500); }
  async ask(jpegBase64, system, schema, question, maxTokens) {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 30000);
    let r;
    try {
      r = await fetch(this.url + '/api/chat', {
        method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model, stream: false, format: schema, keep_alive: '30m',
          options: { temperature: 0, num_predict: maxTokens },
          messages: [{ role: 'system', content: system }, { role: 'user', content: question, images: [jpegBase64] }],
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
    return c;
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
