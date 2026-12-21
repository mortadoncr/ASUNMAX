# État de l'art : bots et IA de poker (décembre 2026)

Ce qui existe en ligne, ce qu'on peut réutiliser dans le projet, et pourquoi.

## 1. Bots qui lisent l'écran
| Projet | Ce que c'est | Limite |
|---|---|---|
| [dickreuter/Poker](https://github.com/jjqqkk/Poker) ([fork](https://github.com/Bonobo791/Poker)) | Le bot open source le plus connu (Python), capture d'écran du client de poker | Zones à calibrer à la main pour chaque table et chaque site |
| [wb-08/PokerVision](https://github.com/wb-08/PokerVision) | Lecture de table par vision | Un seul thème graphique, 6 joueurs |
| [Tupacula/poker](https://github.com/Tupacula/poker) | Lecture d'écran avec calibrage | Calibrage manuel |
| [arnenoori/gto-poker-bot](https://github.com/arnenoori/gto-poker-bot) | Bot GTO basé sur *self-operating-computer* | Prototype |
| [Projet Stanford CS231n](https://cs231n.stanford.edu/2024/papers/poker-game-state-detection.pdf) | Vision + théorie des jeux | Projet étudiant |

**Notre différence :** Claude lit n'importe quelle table sans calibrage, depuis un téléphone.

## 2. Solveurs GTO (la stratégie « parfaite »)
| Projet | Ce que c'est | Réutilisable ? |
|---|---|---|
| [b-inary/postflop-solver](https://www.github.com/b-inary/postflop-solver) + [WASM Postflop](https://www.github.com/b-inary/wasm-postflop) | Solveur postflop en Rust, **tourne dans le navigateur** (WebAssembly). Résultats quasi identiques à PioSOLVER d'après l'auteur | **Oui**, pour les coups à 2 joueurs après le flop. Licence AGPL. Développement arrêté depuis octobre 2023 |
| [bupticybee/TexasSolver](https://github.com/bupticybee/TexasSolver) | Solveur C++ (CFR), export JSON, version GPU | Pour **pré-calculer** des tableaux, pas en direct sur iPhone |
| [Desktop Postflop](https://github.com/dylan-chong/desktop-postflop) | Version bureau de WASM Postflop | Pour l'étude |

## 3. IA de recherche (type Pluribus)
| Projet | Ce que c'est |
|---|---|
| [Agnar22/Pluribus](https://www.github.com/Agnar22/Pluribus), [fedden poker_ai](https://www.github.com/deremios/pluribus-poker-AI), [ivng8/PokerAI](https://github.com/ivng8/PokerAI), [Gongsta/Poker-AI](https://github.com/Gongsta/Poker-AI) | Réimplémentations de Pluribus (MCCFR) |
| [RLCard](https://arxiv.org/pdf/1910.04376), OpenSpiel, OpenHoldem | Environnements de recherche (CFR, DQN, NFSP) |

**Pas réutilisable en direct :** entraîner une stratégie de ce type demande des jours de calcul sur serveur. Pluribus (2019) et Libratus (2017) ont battu des pros, mais avec énormément de calcul.

## 4. Les LLM jouent mal au poker
- [PokerBench](https://arxiv.org/html/2501.08328v1) : 11 000 situations, tous les LLM testés sont loin du jeu optimal.
- [Benchmark GTO Wizard](https://arxiv.org/html/2603.23660) : GPT-5.4, Claude Opus 4.6, Gemini 3.1… *« tous restent très en dessous »* du bot GTO.
- [JoeAzar/pokerbench](https://github.com/JoeAzar/pokerbench) : tournois entre LLM.
- [PokerSkill](https://arxiv.org/pdf/2605.30094) (2026) : tentative de faire jouer les LLM à haut niveau sans solveur.

**Conclusion pour le projet :** c'est pour ça que Claude ne fait que *lire* l'image et qu'un moteur mathématique *décide*.

## 5. Briques techniques réutilisables
| Besoin | Meilleure option trouvée |
|---|---|
| Évaluer les mains plus vite (donc des calculs plus précis) | [phe](https://github.com/thlorenz/phe), [@pokertools/evaluator](https://classic.yarnpkg.com/en/package/@pokertools/evaluator) (~17 M mains/s d'après leurs auteurs) |
| Lire les cartes **sur l'iPhone, gratuitement** | Modèles YOLO de cartes : [Roboflow Universe](https://universe.roboflow.com/augmented-startups/playing-cards-ow27d), [ONNX sur Hugging Face](https://huggingface.co/sroot/yolo11s-playing-cards-detector). Exemple dans le navigateur : [roboflow/blackjack-basic-strategy](https://www.github.com/roboflow/blackjack-basic-strategy). Attention : faiblesses sur certaines figures noires, poids Ultralytics sous AGPL |
| ICM (tournois) | [wasm-icm-calculator](https://awesome.ecosyste.ms/projects/github.com%2Fwhywaita%2Fwasm-icm-calculator), [mtt-icm](https://github.com/PittsCraft/mtt-icm). Formule simple, réimplémentable en JS |
| Push/fold Nash | Pas de source ouverte fiable trouvée (ICMIZER, HoldemResources sont payants) : à calculer nous-mêmes |
| Ranges préflop | [data614/Ignition](https://github.com/data614/Ignition) (JSON 6-max 100bb, « curated »), [libregto](https://github.com/rdpharr/libregto), [rangeassistant](https://awesome.ecosyste.ms/projects/github.com%2Fholdempokertools%2Frangeassistant) |
| Statistiques des adversaires (HUD) | [easyPokerHUD](https://github.com/Guuo/easyPokerHUD), [PokerMuck](https://www.github.com/pierotofy/PokerMuck), [pokerHUD](https://github.com/dclong/pokerHUD), FPDB : mêmes stats que nous (VPIP, PFR, AF), plus le **3-bet**, le **c-bet** et les stats **par position** |
| S'entraîner contre un bot fort | Slumbot (bot heads-up de référence, API publique en 2019, état actuel non vérifié) |

## 6. Plan d'amélioration retenu
1. **Position + ranges préflop par position** (gros gain, rapide à faire).
2. **Évaluateur rapide** (phe) : 10× plus de simulations, donc des conseils plus précis.
3. **Push/fold Nash** calculé par nous + **ICM** pour les tournois.
4. **Stats HUD complètes** : 3-bet, c-bet, fold au c-bet, par position.
5. **Coups mixtes** (un peu de hasard) pour ne pas être prévisible.
6. **Solveur WASM Postflop** pour les coups à 2 joueurs après le flop (à tester sur iPhone : vitesse et mémoire).
7. **Lecture des cartes sur l'iPhone** (YOLO ONNX) : gratuit et plus rapide ; Claude reste nécessaire pour les pseudos et les montants.

*Les licences, l'état de maintenance et les performances annoncées viennent des pages des projets et n'ont pas été vérifiés un par un.*
