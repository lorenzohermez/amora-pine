# Amora Pine : version web

Jeu de déduction **Amora Pine** pour navigateur : React 19 + TypeScript + Vite, sans serveur.
Le site est 100 % statique, donc hébergeable gratuitement sur **GitHub Pages**.

Cette version reprend l'architecture et le comportement de la version Python/Pygame
(mêmes règles, mêmes **seeds** : une seed donne exactement la même mine dans les deux versions),
mais se charge en une fraction de seconde (≈ 80 Ko compressés) et s'adapte à tous les écrans.

> **Avertissement** : projet de fan inspiré d'un jeu de société de Junghee Choi et Wanjin Gill
> (édition française Miraludo), non affilié à leurs ayants droit.
> Avant toute diffusion publique large ou commerciale, vérifiez les droits (nom, règles, visuels).

## Démarrage rapide

Prérequis : **Node.js ≥ 22.18** (les tests s'exécutent directement en TypeScript).

```bash
npm install        # installe les dépendances (crée package-lock.json : à versionner)
npm run dev        # serveur de développement : http://localhost:5173
npm test           # 185 tests (moteur, contrôleur, parité avec la version Python)
npm run typecheck  # vérification stricte des types
npm run build      # site statique dans dist/
npm run preview    # essayer le site construit
```

## Publier sur GitHub Pages

1. Créez un dépôt GitHub et poussez ce dossier sur la branche `main`.
2. Dans le dépôt : **Settings → Pages → Build and deployment → Source : « GitHub Actions »**.
3. Chaque push sur `main` lance `.github/workflows/deploy.yml` : tests, construction, mise en ligne.
4. Le jeu est disponible sur `https://<compte>.github.io/<depot>/`.

Le site utilise des chemins relatifs (`base: "./"`) : il fonctionne à la racine comme dans un sous-dossier.
Pensez à versionner `package-lock.json` après le premier `npm install` : le workflow l'utilise alors (`npm ci`).

## Seeds et liens de défi

Le code de partie a la forme `SEED` ou `SEED#EXT` :

| Code | Signification |
| --- | --- |
| `K7Q2MX` | partie de base (5 gemmes) |
| `K7Q2MX#D` | + extension Diamant |
| `K7Q2MX#N` | + extension Corps noir |
| `K7Q2MX#DN` | + Diamant et Corps noir |

La seed est normalisée (majuscules, caractères non imprimables retirés) puis alimente un
générateur Mersenne Twister **compatible avec `random.Random` de Python** : même seed, même mine.

Le bouton **Lien** copie une adresse de défi, par exemple `…/?seed=K7Q2MX%23DN`.
L'adresse du navigateur suit la partie en cours : copier l'URL suffit pour partager.
Sans paramètre `seed`, une partie aléatoire est lancée.

## S'adapter à tous les écrans

* Le plateau est un **SVG à `viewBox` fixe** : il est redessiné net à n'importe quelle taille ou
  densité de pixels, du petit téléphone à l'écran 4K, sans image bitmap.
* **Deux mises en page** : colonne unique en portrait (plateau, outils, inventaire, historique,
  barre d'actions collée en bas) ; deux colonnes en paysage ou sur grand écran (plateau à gauche,
  panneaux à droite). Un mode compact existe pour les téléphones tenus en paysage.
* Textes et boutons en `rem` avec une taille de base qui grandit avec l'écran ; boutons d'au moins
  44 px sur les écrans tactiles, et zone de toucher des points du bord élargie à une case entière.
* Souris, clavier (G/S/N, R/F, flèches, Échap, H…) et tactile : appui long = clic droit.
* Respect de `prefers-reduced-motion`, rôles ARIA, focus visible, fenêtres natives `<dialog>`.

## Architecture

Même principe que la version Python : **aucune logique de jeu dans l'interface**.

```
src/
├── engine/            Règles pures, sans DOM ni React
│   ├── models.ts        Données : plateau, gemmes, orientations, ports, couleurs
│   ├── prng.ts          SHA-512 + Mersenne Twister compatibles Python
│   ├── engine.ts        Mélange des couleurs, trajets des ondes, génération, validation, session
│   ├── history.ts       Journal des tours
│   └── index.ts
├── controller/        Machine à états de l'interface, indépendante de React
│   ├── controller.ts    Actions, messages, confirmations, raccourcis, instantané immuable
│   └── url.ts           Lecture/écriture des liens ?seed=
└── ui/                Affichage uniquement (React)
    ├── geometry.ts      Calculs de géométrie du plateau (purs, testés)
    ├── theme.ts · hooks.ts · clipboard.ts · styles.css
    ├── App.tsx · main.tsx
    └── components/      Board (SVG), Panels, Dialogs, Gem, Swatch
tests/                 node:test : moteur, contrôleur, géométrie, parité Python
tools/                 gen_python_reference.py : régénère tests/fixtures/python_reference.json
```

Le contrôleur publie un `Snapshot` immuable lu par React via `useSyncExternalStore` ; les
dépendances (hasard, presse-papiers, horloge) sont injectées, ce qui rend tout testable.
Invariant de secret : tant que la partie est en cours, aucune information sur la solution
n'existe dans l'état exposé à l'interface.

## Tests

`npm test` exécute 185 tests avec le lanceur intégré de Node :

* **moteur** : règles du livret (12 figures), mélange des couleurs, placement, déductibilité,
  générateur, sessions ;
* **parité Python** : 224 mines et 36 réponses d'ondes comparées à des valeurs produites par la
  version Python (`tests/fixtures/python_reference.json`), plus 1 500 tirages du générateur ;
* **contrôleur** : scénarios et test de robustesse de 20 000 actions aléatoires avec vérification
  du secret ;
* **géométrie** et **liens**.

Pour régénérer la référence Python :
`python tools/gen_python_reference.py <dossier_amora_pine> tests/fixtures/python_reference.json`.
