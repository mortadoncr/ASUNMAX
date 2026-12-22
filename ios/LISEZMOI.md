# Installer l'appli sur l'iPhone

1. Dans Xcode : **Open**, puis choisis `PokerEntraineur.xcodeproj`.
2. Colonne de gauche : clique sur **PokerEntraineur** (icône bleue tout en haut), puis sur l'onglet **Signing & Capabilities**.
3. **Team** : choisis ton nom suivi de « (Personal Team) ». Si la liste est vide : « Add an Account… » et connecte ton identifiant Apple.
4. Branche l'iPhone, déverrouille-le et choisis-le en haut de la fenêtre à la place de « Any iOS Device ».
5. Appuie sur **▶**.
6. La première fois, l'iPhone refuse d'ouvrir l'appli : Réglages → Général → VPN et gestion de l'appareil → ton identifiant → **Faire confiance**. Puis rouvre l'appli.

## Tous les 7 jours
Avec un compte Apple gratuit, l'appli cesse de s'ouvrir au bout de 7 jours. Rebranche l'iPhone et appuie sur ▶ : les profils et le bilan sont conservés.
**Ne supprime pas l'appli de l'iPhone** : c'est ça qui efface les données. Pour être tranquille, utilise « Sauvegarder mes données » sur l'écran d'accueil et enregistre le fichier dans iCloud Drive.

## Modifier l'appli
`ios/PokerEntraineur/web/index.html` est généré par `npm run build` à partir de `pages/table.html` et `src/table/`. Ne le modifie pas à la main.
