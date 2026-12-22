# Poker IA : plan de l'appli iPhone (entraînement et analyse)

Brouillon : le périmètre final reste à choisir par l'utilisateur. Rien n'est codé.

## Périmètre
- **Entraînement :** parties contre des bots, avec une explication de chaque coup.
- **Analyse après la partie :** import d'un historique une fois la partie finie, erreurs et points faibles.
- **Option, table privée :** multijoueur sur notre propre table, où tous les joueurs savent que l'IA est là.
- **Hors périmètre :** toute aide en direct sur une table de poker en ligne tierce (lecture d'écran, caméra).

## Contraintes
- iPhone XR (A12, 3 Go de RAM), calculs 100 % locaux, sans API payante.
- Installation par Xcode avec un compte Apple gratuit (à réinstaller tous les 7 jours).
- Interface en paysage, sans défilement pour les infos principales.

## Moteur (à refaire et à mesurer)
Le moteur web actuel n'a été testé qu'en simulation : sa force est inconnue.
1. Évaluateur de mains rapide, comparé à l'actuel sur un grand nombre de mains.
2. Préflop selon la position et la profondeur de tapis.
3. Push/fold d'équilibre pour les tapis courts, ICM en tournoi.
4. Postflop : equity contre une range estimée, cotes, tailles de mise, coups mixtes.
5. Mesure contre un bot de référence et sur des cas connus, avant et après chaque changement.

## Étapes
1. Moteur en Swift pur, testable hors iPhone.
2. Import et analyse d'historiques.
3. Interface SwiftUI, puis essai sur l'iPhone XR.
