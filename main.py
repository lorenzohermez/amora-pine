"""Point d'entrée d'Amora Pine : lecture des options et boucle principale Pygame."""

from __future__ import annotations

import argparse
import sys
from typing import Sequence

import pygame

from engine import parse_game_code, random_seed
from models import GameOptions
from ui_pygame import WINDOW_SIZE, OrapaApp

FPS = 60


def read_options(argv: Sequence[str] | None = None) -> tuple[str, GameOptions]:
    parser = argparse.ArgumentParser(description="Amora Pine, jeu de déduction.")
    parser.add_argument("--seed", help="seed ou code de partie (ex. K7Q2MX ou K7Q2MX#DN)")
    parser.add_argument("--diamant", action="store_true", help="ajoute l'extension Diamant")
    parser.add_argument("--corps-noir", action="store_true", help="ajoute le Corps noir")
    parser.add_argument("--duel", action="store_true", help="une seule proposition au lieu de deux")
    args = parser.parse_args(argv)
    options = GameOptions(args.diamant, args.corps_noir, 1 if args.duel else 2)
    if args.seed is None:
        return random_seed(), options
    try:
        return parse_game_code(args.seed, options)
    except ValueError as error:
        parser.error(str(error))


def open_window() -> pygame.Surface:
    try:
        # SCALED : la fenêtre se redimensionne sans fausser les coordonnées de la souris.
        return pygame.display.set_mode(WINDOW_SIZE, pygame.SCALED | pygame.RESIZABLE)
    except pygame.error:
        return pygame.display.set_mode(WINDOW_SIZE)


def main(argv: Sequence[str] | None = None) -> int:
    seed, options = read_options(argv)
    pygame.init()
    pygame.display.set_caption("Amora Pine")
    app = OrapaApp(open_window(), seed, options)
    pygame.key.set_repeat(400, 40)
    clock = pygame.time.Clock()
    running = True
    while running:
        dt = clock.tick(FPS) / 1000.0
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                running = False
            else:
                app.handle_event(event)
        app.update(dt)
        app.draw()
        pygame.display.flip()
    pygame.quit()
    return 0


if __name__ == "__main__":
    sys.exit(main())
