"""Point d'entrée de la version navigateur (construite avec pygbag, voir build_web.py).

Différences avec le ``main.py`` de bureau : la boucle est asynchrone pour rendre la main
au navigateur à chaque image, et le code de partie se lit dans l'adresse de la page.
"""

import asyncio
from urllib.parse import parse_qs

import pygame

from engine import parse_game_code, random_seed
from models import GameOptions
from ui_pygame import WINDOW_SIZE, OrapaApp, browser_window


def initial_game() -> tuple[str, GameOptions]:
    """Lit « ?seed=CODE » dans l'adresse, sinon tire une mine au hasard."""
    window = browser_window()
    if window is not None:
        values = parse_qs(str(window.location.search).lstrip("?")).get("seed")
        if values:
            code = values[0]
            # Un « #DN » non encodé est vu par le navigateur comme une ancre.
            anchor = str(window.location.hash).upper()
            if anchor in ("#D", "#N", "#DN"):
                code += anchor
            try:
                return parse_game_code(code)
            except ValueError:
                pass
    return random_seed(), GameOptions()


async def main() -> None:
    pygame.init()
    pygame.display.set_caption("Amora Pine")
    screen = pygame.display.set_mode(WINDOW_SIZE)  # le navigateur gère la mise à l'échelle
    app = OrapaApp(screen, *initial_game())
    pygame.key.set_repeat(400, 40)
    clock = pygame.time.Clock()
    while True:
        dt = clock.tick(60) / 1000.0
        for event in pygame.event.get():
            app.handle_event(event)
        app.update(dt)
        app.draw()
        pygame.display.flip()
        await asyncio.sleep(0)


# pygbag exige que cet appel soit la dernière instruction du fichier.
asyncio.run(main())
