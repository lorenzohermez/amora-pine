# Amora Pine en Python / Pygame

Adaptation numérique personnelle du jeu de déduction **Amora Pine** (Junghee Choi et Wanjin Gill,
édition française Miraludo). Le programme tient le rôle du maître du jeu.

## Installation

Python 3.10 ou plus récent.

```bash
cd orapa_mine
python -m venv .venv
source .venv/bin/activate          # Windows : .venv\Scripts\activate
pip install -r requirements.txt
python main.py
```

Sous Linux, la copie de la seed peut nécessiter `xclip`, `xsel` ou `wl-clipboard`.

### Options de lancement

```bash
python main.py --seed K7Q2MX        # rejouer une mine précise
python main.py --seed "K7Q2MX#DN"   # code complet, avec extensions
python main.py --diamant --corps-noir
python main.py --duel               # une seule proposition au lieu de deux
```

## Version navigateur et GitHub Pages

La version navigateur est construite avec [pygbag](https://pypi.org/project/pygbag/), qui exécute
Python dans la page : aucun serveur n'est nécessaire.

### Essayer sur son ordinateur

```bash
pip install pygbag==0.9.3
python build_web.py --serve        # puis ouvrir http://localhost:8000
```

Le premier chargement est plus long.

### Publier

1. Créer un dépôt GitHub (public avec un compte gratuit), par exemple `orapa-mine`.
2. Dans le dépôt : Settings, Pages, Source : **GitHub Actions**.
3. Envoyer le contenu de ce dossier sur la branche `main`, dossier caché `.github` compris :

```bash
git init -b main
git add .
git commit -m "Amora Pine"
git remote add origin https://github.com/VOTRE_PSEUDO/orapa-mine.git
git push -u origin main
```

4. Suivre l'onglet Actions. Le jeu sera à `https://VOTRE_PSEUDO.github.io/orapa-mine/`.

Chaque envoi sur `main` relance les tests puis republie le site.

Pour défier un ami, ajoutez le code à l'adresse : `.../orapa-mine/?seed=K7Q2MX`. Avec extensions,
écrivez `%23` à la place du `#` : `?seed=K7Q2MX%23DN`.

Dans le navigateur, « Coller » ouvre une boîte de saisie. L'écran est conçu en 1280 x 800 : il sera
petit sur un téléphone.

## Tests

```bash
python -m pytest
```

Les tests n'ont pas besoin de Pygame. Ils rejouent notamment les exemples de rayons et les schémas
de couleurs du livret.

## Arborescence

```
orapa_mine/
├── main.py            point d'entrée et boucle principale
├── models.py          données pures : grille, gemmes, orientations, points du bord
├── engine.py          règles : seed, placement, ondes, couleurs, victoire, partie
├── history.py         historique des tours et filtres
├── ui_pygame.py       affichage et saisie (aucun calcul de trajectoire)
├── web/main.py        point d'entrée de la version navigateur
├── build_web.py       assemble et construit la version navigateur
├── .github/workflows/pages.yml   publication sur GitHub Pages
├── requirements.txt
├── pytest.ini
└── tests/
    └── test_engine.py
```

## Comment jouer

1. Cliquez un point du bord (1-18, A-R) : le point de sortie et la couleur s'affichent.
2. Ou choisissez « Sonder une case » (S) et cliquez une case.
3. Posez vos hypothèses avec les gemmes de l'inventaire, annotez des cases (N).
4. Cliquez « Valider la solution ».

| Commande | Effet |
|---|---|
| G / S / N | placer des gemmes / sonder une case / annoter |
| R, molette, clic droit sur une case vide | pivoter |
| F | retourner (miroir) |
| Clic sur une gemme posée | la reprendre |
| Clic droit ou Suppr sur une gemme | la retirer |
| Flèches haut et bas | parcourir l'historique |
| H / Échap | aide / fermer, désélectionner |

Pendant la partie, l'animation d'un tir ne montre que l'entrée et la sortie : le trajet révélerait
la mine. Après la fin de partie, cliquez un point du bord ou une ligne de l'historique pour voir le
trajet complet, ou « Tous les trajets ».

## Seed et défis entre amis

* Le bouton « Copier » donne le code de la partie ; l'ami le colle dans « Saisir une seed ».
* Les extensions font partie du code : `#D` (Diamant), `#N` (Corps noir), `#DN` (les deux).
* La casse et les espaces autour sont ignorés.
* Les deux joueurs doivent utiliser la même version du programme.

## Choix d'application des règles

| Point | Choix retenu |
|---|---|
| Numérotation | haut 1-10, droite 11-18, gauche A-H, bas I-R |
| Règle d (contacts) | aucun segment de bord commun, diagonale comprise ; contact par un point permis |
| Règle e (gemme cachée) | chaque gemme doit être atteinte en ligne droite depuis au moins un point du bord. Exiger la visibilité depuis les quatre côtés invaliderait le plateau d'exemple du livret |
| Parallélogramme rouge | peut être retourné. Pour l'interdire : `flippable=False` dans `GEM_SPECS` (`models.py`), ce qui change les mines produites par les seeds |
| Orange clair | rouge + jaune + blanc : seule combinaison non illustrée dans le livret, déduite par analogie |
| Diamant | petit triangle de tangram (base 2 cases, hauteur 1) |
| Corps noir | rectangle 2 × 1 |
| Case sondée | la réponse donne la couleur, jamais la forme ; une demi-case compte comme occupée |
| Question déjà posée | gratuite, y compris depuis le point de sortie d'une onde connue |
| Propositions | deux (mode maître du jeu) ou une (« duel »). Une proposition irrégulière est refusée sans être décomptée |
| Équité | une mine que ni les ondes ni les cases ne permettraient de départager d'une autre est écartée au tirage |

**Non inclus** : la partie à deux en alternance (chacun cachant sa mine, avec tour de réponse) et
le suivi de plusieurs prospecteurs.
