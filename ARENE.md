# Mesure de la force du moteur

`npm run arene` lance la mesure (environ 1 minute). Unité : grosses blindes gagnées pour 100 mains (BB/100), avec l'intervalle de confiance à 95 %.
Chaque donne est rejouée à toutes les places avec les mêmes cartes, et les tapis repartent à zéro à chaque main.
Le moteur ne voit jamais les cartes des autres. Il apprend le style de ses adversaires au fil des mains.

| Situation | Nouveau moteur | Ancien moteur |
|---|---|---|
| Duel nouveau contre ancien, 40 BB (54 592 mains) | +10 ± 5 | |
| Duel nouveau contre ancien, 10 BB | +13 ± 4 | |
| Duel contre le bot « solide », 40 BB | +68 ± 7 | +37 ± 10 |
| Table de 5, bots de styles variés | +201 ± 44 | +151 ± 50 |
| Table de 5, surtout des bots solides | +90 ± 21 | +72 ± 30 |
| Piège : adversaire qui fait toujours tapis | +146 ± 22 | |
| Piège : adversaire qui paye toujours | +622 ± 36 | |

## Limites
- Aux tables de 5, les intervalles des deux moteurs se recoupent : l'écart n'y est pas prouvé.
- Ces bots sont simples et ne s'adaptent pas. Ces chiffres ne disent rien du niveau contre de bons joueurs humains.
- Le moteur a des milliers de mains pour apprendre le style de l'adversaire, bien plus que dans une vraie partie.
- Les tells de timing ne sont pas mesurés ici, et il n'y a pas de calcul ICM pour les tournois.
- Les tableaux « tapis ou se coucher » sont calculés à l'équilibre avec une approximation : un seul payeur à la fois, sans ante.

## Fichiers
`src/brain/brain.js` (décisions), `fast.js` (évaluateur), `nash.js` (tableaux, générés par `nash.gen.mjs`), `state.js` (lecture de notre table), `arena.mjs` (mesure).
Ce moteur est branché sur la table du projet, pas sur le coach caméra.
