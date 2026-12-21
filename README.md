# ♠ Poker IA : coach de poker par caméra

Projet de démonstration pour un exposé : un iPhone filme l'écran d'une partie de poker, une IA lit la table et un moteur de poker conseille le coup, avec une explication pour apprendre.

## Fonctionnement

```
📱 caméra ──photo──▶ Claude (vision) ──JSON──▶ suivi des joueurs ──▶ moteur poker ──▶ conseil + explication
          toutes les 1,5 à 4 s      cartes, pseudos,    actions et temps     equity Monte-Carlo,
                                   mises, à qui de jouer  de réflexion,      pot odds, ranges,
                                                         profils par pseudo  exploitation des profils
```

- **Le LLM (Claude Haiku 5.5, le modèle le moins cher) ne fait que lire l'image** (≈1 à 3 s). La décision est calculée en local en environ 50 ms : c'est plus rapide, moins cher et explicable.
- **Profil par pseudo**, enregistré sur le téléphone : VPIP, PFR, agressivité, fréquence d'abandon face à une mise, bluffs montrés au showdown, temps de réflexion moyen.
- **Détection de « tells » de timing** : l'appli compare le temps qu'un joueur met à miser quand il bluffe et quand il a une grosse main (mains révélées au showdown).
- **Adaptation à chaque joueur** : on bluffe plus contre ceux qui se couchent souvent, on paye plus large contre les bluffeurs, on ne bluffe jamais une calling station.

## Les pages

| Page | Sur quel appareil | Rôle |
|---|---|---|
| `coach.html` | iPhone | Caméra + conseil en direct. Inclut un mode manuel hors ligne. |
| `table.html` | PC ou vidéoprojecteur | Table de démo contre 4 bots aux styles différents, avec des tells volontaires. Option « cerveau de l'IA » sans caméra. |

## Lancer

```bash
npm install
npm run build      # génère le site statique dans docs/
npm test           # simule 1500 mains entre bots (vérifie le moteur)
```

Le site dans `docs/` est 100 % statique. Pour la caméra, l'iPhone exige du **https** : publie `docs/` avec GitHub Pages (Settings → Pages → branche `main`, dossier `/docs`).

Il faut une **clé API Anthropic** (console.anthropic.com), saisie dans le coach. Elle reste sur le téléphone. Mets une limite de dépenses sur la clé.

### Coût (réglé au minimum)
- Modèle **Claude Haiku 5.5** : environ 0,02 centime par photo, soit environ 1 centime pour 50 photos.
- **Envoi seulement si l'écran change** : le téléphone compare les images en local, gratuitement, et n'appelle l'IA que si la table a bougé (ou au plus tard toutes les 20 s).
- **Seule la zone utile est envoyée** (le rectangle pointillé), réduite à 1000 px.
- **Gratuit** : le mode manuel du coach et le « cerveau de l'IA » de la table n'utilisent pas l'API.
- **Hébergement gratuit** avec GitHub Pages.
- Conseil : pose le téléphone sur un support. S'il bouge, l'image change et l'appli envoie plus de photos.

## Fair-play

Le projet est fait pour une démonstration où tout le monde est prévenu. Sur les sites de poker en ligne, les assistants en temps réel sont interdits par les conditions d'utilisation, même en partie privée.

## Code

- `src/engine/` : évaluateur de mains, ranges préflop, Monte-Carlo, profils, conseiller (`advisor.js`)
- `src/coach/` : lecture d'image par Claude (`vision.js`), suivi image par image (`tracker.js`), interface
- `src/table/` : moteur Texas Hold'em No-Limit avec side pots, bots
