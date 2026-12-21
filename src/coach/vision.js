// Lecture de l'écran filmé : une photo -> l'état de la table en JSON, via Claude (vision).
// Le LLM ne fait QUE lire l'image ; la décision est calculée localement par le moteur (advisor.js).
import Anthropic from '@anthropic-ai/sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';

// Modèle le moins cher (vision incluse) : 0,10 $ / M tokens en entrée, 0,50 $ / M en sortie.
export const MODEL = 'claude-haiku-5-5';
const PRICE_IN = 0.10 / 1e6, PRICE_OUT = 0.50 / 1e6;

const num = { type: ['number', 'null'] };
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['table_visible', 'hand_label', 'hero_cards', 'board', 'pot', 'big_blind', 'to_call', 'hero_to_act', 'players'],
  properties: {
    table_visible: { type: 'boolean', description: 'true si une table de poker est lisible sur la photo' },
    hand_label: { type: ['string', 'null'], description: 'numéro ou identifiant de la main s\'il est affiché (ex: "Main n°12")' },
    hero_cards: { type: 'array', items: { type: 'string' }, description: 'les 2 cartes face visible du joueur dont c\'est l\'écran, format "Ah", "Td", "7c", "Ks" (T = 10 ; s pique, h cœur, d carreau, c trèfle)' },
    board: { type: 'array', items: { type: 'string' }, description: 'cartes communes au centre, même format' },
    pot: { ...num, description: 'montant total du pot affiché' },
    big_blind: { ...num, description: 'grosse blinde si affichée' },
    to_call: { ...num, description: 'montant à payer affiché sur le bouton "Suivre/Call", 0 si le bouton propose "Check", null si aucun bouton' },
    hero_to_act: { type: 'boolean', description: 'true si c\'est au joueur de l\'écran de jouer (boutons d\'action visibles / surlignés)' },
    players: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['name', 'is_hero', 'stack', 'bet', 'status', 'to_act', 'last_action', 'shown_cards'],
        properties: {
          name: { type: 'string', description: 'pseudo exact affiché' },
          is_hero: { type: 'boolean' },
          stack: num,
          bet: { ...num, description: 'mise posée devant le joueur pendant ce tour d\'enchères (0 si aucune)' },
          status: { type: 'string', enum: ['active', 'folded', 'allin', 'out'] },
          to_act: { type: 'boolean', description: 'true si c\'est à ce joueur de parler (surbrillance, minuteur)' },
          last_action: { type: ['string', 'null'], description: 'dernière action affichée sous le pseudo (fold, check, call, bet, raise, all-in)' },
          shown_cards: { type: 'array', items: { type: 'string' }, description: 'cartes retournées visibles de ce joueur (showdown), sinon []' },
        },
      },
    },
  },
};

const SYSTEM = `Tu lis des photos d'un écran de poker Texas Hold'em prises avec un téléphone (reflets, angle, flou possibles).
Retranscris uniquement ce qui est visible. Si une valeur est illisible, mets null (ou [] pour les cartes) plutôt que de deviner.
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
      max_tokens: 1500,
      // Lire une image ne demande pas de réflexion : on la coupe pour répondre plus vite
      thinking: { type: 'disabled' },
      output_config: { effort: 'low', format: jsonSchemaOutputFormat(SCHEMA) },
      system: SYSTEM,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: 'Lis l\'état de cette table de poker.' },
      ] }],
    });
    this.calls++;
    this.spent += res.usage.input_tokens * PRICE_IN + res.usage.output_tokens * PRICE_OUT;
    if (res.stop_reason === 'refusal') throw new Error('Lecture refusée par le modèle');
    if (!res.parsed_output) throw new Error('Réponse illisible');
    return res.parsed_output;
  }
}

export function describeError(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'Clé API invalide';
  if (e instanceof Anthropic.RateLimitError) return 'Trop de requêtes, ralentis l\'intervalle';
  if (e instanceof Anthropic.APIConnectionError) return 'Pas de connexion à l\'API';
  if (e instanceof Anthropic.APIError) return `Erreur API ${e.status}`;
  return e.message || String(e);
}
