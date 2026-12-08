"""Interface graphique Pygame d'Amora Pine : affichage et saisie uniquement.

Trajectoires, couleurs, règles de placement et conditions de victoire viennent
exclusivement de ``engine`` ; ce module se contente de les dessiner.
"""

from __future__ import annotations

import math
import shutil
import subprocess
import sys
from dataclasses import dataclass
from enum import Enum
from functools import partial
from typing import Any, Callable, Final, Sequence

import pygame

from engine import (
    COLOR_MIX,
    MAX_SEED_LENGTH,
    GameSession,
    parse_game_code,
    random_seed,
    validate_placement,
)
from history import HistoryEntry, QueryKind
from models import (
    BOARD_HEIGHT,
    BOARD_WIDTH,
    GEM_SPECS,
    PORTS,
    CellContent,
    CellShape,
    Coord,
    Direction,
    GameOptions,
    GameStatus,
    GemKind,
    NoteMark,
    Piece,
    Pigment,
    Port,
    RayResult,
    RayTrace,
    Shape,
    Side,
    WaveColor,
    shape_of,
)

RGB = tuple[int, int, int]
Point = tuple[float, float]
Action = Callable[[], None]

# --------------------------------------------------------------------------- Mise en page

WINDOW_SIZE: Final = (1280, 800)
CELL: Final = 60
BOARD_X: Final = 90
BOARD_Y: Final = 112
BOARD_W: Final = BOARD_WIDTH * CELL
BOARD_H: Final = BOARD_HEIGHT * CELL
PORT_SIZE: Final = 36
PORT_GAP: Final = 6
PANEL_X: Final = 760
SIDE_X: Final = 776
SIDE_W: Final = 488
HISTORY_Y: Final = 392
ROW_H: Final = 32
VISIBLE_ROWS: Final = 10
PULSE_SECONDS: Final = 1.3
PATH_CELLS_PER_SECOND: Final = 22.0

# --------------------------------------------------------------------------- Palette

BG: Final[RGB] = (23, 21, 30)
PANEL: Final[RGB] = (33, 30, 43)
BOARD_BG: Final[RGB] = (52, 45, 58)
GRID: Final[RGB] = (88, 78, 98)
TEXT: Final[RGB] = (236, 232, 242)
MUTED: Final[RGB] = (158, 150, 174)
ACCENT: Final[RGB] = (242, 183, 64)
EXIT_MARK: Final[RGB] = (80, 215, 235)
DANGER: Final[RGB] = (232, 82, 82)
SUCCESS: Final[RGB] = (98, 196, 128)
BUTTON: Final[RGB] = (62, 56, 78)
BUTTON_HOVER: Final[RGB] = (84, 76, 104)
DARK_TEXT: Final[RGB] = (24, 20, 28)

WAVE_RGB: Final[dict[WaveColor, RGB]] = {
    WaveColor.TRANSPARENT: (190, 192, 205),
    WaveColor.RED: (214, 52, 58),
    WaveColor.YELLOW: (248, 202, 24),
    WaveColor.BLUE: (38, 104, 214),
    WaveColor.WHITE: (246, 248, 252),
    WaveColor.PINK: (244, 148, 180),
    WaveColor.LIGHT_YELLOW: (253, 241, 160),
    WaveColor.LIGHT_BLUE: (140, 208, 246),
    WaveColor.ORANGE: (240, 128, 26),
    WaveColor.VIOLET: (136, 62, 186),
    WaveColor.GREEN: (38, 152, 74),
    WaveColor.LIGHT_ORANGE: (250, 192, 134),
    WaveColor.LIGHT_VIOLET: (196, 164, 232),
    WaveColor.LIGHT_GREEN: (164, 228, 152),
    WaveColor.BLACK: (8, 8, 10),
    WaveColor.GRAY: (130, 130, 136),
}
PIGMENT_COLOR: Final[dict[Pigment, WaveColor]] = {
    Pigment.RED: WaveColor.RED,
    Pigment.YELLOW: WaveColor.YELLOW,
    Pigment.BLUE: WaveColor.BLUE,
    Pigment.WHITE: WaveColor.WHITE,
}
GEM_RGB: Final[dict[GemKind, RGB]] = {
    GemKind.BLUE_TRIANGLE: (46, 112, 216),
    GemKind.WHITE_TRIANGLE: (230, 234, 242),
    GemKind.RED_PARALLELOGRAM: (208, 58, 64),
    GemKind.YELLOW_TRIANGLE: (242, 194, 36),
    GemKind.WHITE_RHOMBUS: (230, 234, 242),
    GemKind.DIAMOND: (146, 218, 228),
    GemKind.BLACK_BODY: (10, 10, 14),
}
CONTENT_RGB: Final[dict[CellContent, RGB]] = {
    CellContent.RED: GEM_RGB[GemKind.RED_PARALLELOGRAM],
    CellContent.YELLOW: GEM_RGB[GemKind.YELLOW_TRIANGLE],
    CellContent.BLUE: GEM_RGB[GemKind.BLUE_TRIANGLE],
    CellContent.WHITE: GEM_RGB[GemKind.WHITE_TRIANGLE],
    CellContent.DIAMOND: GEM_RGB[GemKind.DIAMOND],
    CellContent.ABSORBED: GEM_RGB[GemKind.BLACK_BODY],
}
NOTE_RGB: Final[dict[NoteMark, RGB]] = {
    NoteMark.RED: GEM_RGB[GemKind.RED_PARALLELOGRAM],
    NoteMark.YELLOW: GEM_RGB[GemKind.YELLOW_TRIANGLE],
    NoteMark.BLUE: GEM_RGB[GemKind.BLUE_TRIANGLE],
    NoteMark.WHITE: GEM_RGB[GemKind.WHITE_TRIANGLE],
}

HELP_RULES: Final = (
    "Une onde part d'un bord et file en ligne droite.",
    "Face plane : demi-tour. Face inclinée : virage à angle droit.",
    "Elle prend les couleurs touchées, chacune une seule fois.",
    "Un tour = une onde, une case sondée ou une proposition.",
    "Redemander une réponse déjà connue est gratuit.",
    "Les gemmes ne se touchent pas par un côté (un coin : oui).",
    "Aucune gemme n'est entièrement cachée depuis les bords.",
    "Diamant : dévie sans colorer. Corps noir : absorbe.",
)
HELP_CONTROLS: Final = (
    "Clic sur un point du bord : émettre une onde",
    "G / S / N : placer, sonder une case, annoter",
    "R, molette ou clic droit : pivoter    F : retourner",
    "Clic sur une gemme posée : la reprendre",
    "Clic droit ou Suppr sur une gemme : la retirer",
    "Flèches haut / bas : parcourir l'historique",
    "Échap : désélectionner ou fermer une fenêtre",
)


class Tool(Enum):
    PLACE = "Placer les gemmes (G)"
    PROBE = "Sonder une case (S)"
    NOTE = "Notes (N)"


@dataclass
class NewGameForm:
    text: str = ""
    diamond: bool = False
    black_body: bool = False
    duel: bool = False
    error: str = ""

    def options(self) -> GameOptions:
        return GameOptions(self.diamond, self.black_body, 1 if self.duel else 2)


@dataclass
class Confirmation:
    title: str
    text: str
    on_confirm: Action


@dataclass
class Message:
    text: str
    color: WaveColor | None = None
    tone: RGB = TEXT


# --------------------------------------------------------------------------- Presse-papiers


def browser_window() -> Any:
    """Objet JavaScript ``window`` dans la version navigateur (pygbag), sinon None."""
    if sys.platform != "emscripten":
        return None
    import platform  # pygbag y ajoute l'attribut « window »

    return getattr(platform, "window", None)


def _clipboard_commands(paste: bool) -> list[list[str]]:
    if sys.platform == "darwin":
        return [["pbpaste"]] if paste else [["pbcopy"]]
    if sys.platform == "win32":
        script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard"
        reader = ["powershell", "-NoProfile", "-Command", script]
        return [reader] if paste else [["clip"]]
    if paste:
        return [
            ["wl-paste", "--no-newline"],
            ["xclip", "-selection", "clipboard", "-o"],
            ["xsel", "--clipboard", "--output"],
        ]
    return [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]]


def copy_to_clipboard(text: str) -> bool:
    window = browser_window()
    if window is not None:
        try:
            window.navigator.clipboard.writeText(text)
            return True
        except Exception:  # erreurs JavaScript de types non connus côté Python
            return False
    try:
        pygame.scrap.put_text(text)  # disponible selon la version de pygame
        return True
    except (AttributeError, NotImplementedError, pygame.error):
        pass
    data = text.encode("utf-16" if sys.platform == "win32" else "utf-8")
    for command in _clipboard_commands(paste=False):
        if shutil.which(command[0]) is None:
            continue
        try:
            # Sorties ignorées : xclip reste actif et bloquerait un tube de capture.
            subprocess.run(
                command,
                input=data,
                check=True,
                timeout=3,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            return True
        except (OSError, subprocess.SubprocessError):
            continue
    return False


def paste_from_clipboard() -> str:
    window = browser_window()
    if window is not None:
        # Lire le presse-papiers exige une autorisation : une boîte de saisie du
        # navigateur fonctionne partout, y compris avec un clavier de téléphone.
        answer = str(window.prompt("Collez ou tapez le code de partie :") or "")
        return "" if answer in ("null", "undefined") else answer
    try:
        return str(pygame.scrap.get_text())
    except (AttributeError, NotImplementedError, pygame.error):
        pass
    for command in _clipboard_commands(paste=True):
        if shutil.which(command[0]) is None:
            continue
        try:
            done = subprocess.run(command, capture_output=True, check=True, timeout=3)
            return done.stdout.decode("utf-8", errors="ignore")
        except (OSError, subprocess.SubprocessError):
            continue
    return ""


# --------------------------------------------------------------------------- Géométrie d'affichage


def readable_on(color: RGB) -> RGB:
    luminance = 0.299 * color[0] + 0.587 * color[1] + 0.114 * color[2]
    return DARK_TEXT if luminance > 135 else TEXT


def cell_origin(cell: Coord) -> tuple[int, int]:
    return BOARD_X + cell.col * CELL, BOARD_Y + cell.row * CELL


def cell_at(pos: tuple[int, int]) -> Coord | None:
    cell = Coord((pos[0] - BOARD_X) // CELL, (pos[1] - BOARD_Y) // CELL)
    return cell if cell.is_inside else None


def port_rect(port: Port) -> pygame.Rect:
    inset = (CELL - PORT_SIZE) // 2
    along_x = BOARD_X + port.index * CELL + inset
    along_y = BOARD_Y + port.index * CELL + inset
    if port.side is Side.TOP:
        return pygame.Rect(along_x, BOARD_Y - PORT_GAP - PORT_SIZE, PORT_SIZE, PORT_SIZE)
    if port.side is Side.BOTTOM:
        return pygame.Rect(along_x, BOARD_Y + BOARD_H + PORT_GAP, PORT_SIZE, PORT_SIZE)
    if port.side is Side.LEFT:
        return pygame.Rect(BOARD_X - PORT_GAP - PORT_SIZE, along_y, PORT_SIZE, PORT_SIZE)
    return pygame.Rect(BOARD_X + BOARD_W + PORT_GAP, along_y, PORT_SIZE, PORT_SIZE)


def cell_polygon(x: float, y: float, size: float, part: CellShape) -> list[Point]:
    top_left, top_right = (x, y), (x + size, y)
    bottom_left, bottom_right = (x, y + size), (x + size, y + size)
    return {
        CellShape.FULL: [top_left, top_right, bottom_right, bottom_left],
        CellShape.HALF_NW: [top_left, top_right, bottom_left],
        CellShape.HALF_NE: [top_left, top_right, bottom_right],
        CellShape.HALF_SE: [top_right, bottom_right, bottom_left],
        CellShape.HALF_SW: [top_left, bottom_right, bottom_left],
    }[part]


def outline_segments(shape: Shape, x: float, y: float, size: float) -> list[tuple[Point, Point]]:
    """Contour extérieur d'une pièce (sans les lignes internes entre ses cases)."""
    occupied = {(cx, cy): part for cx, cy, part in shape.cells}
    segments: list[tuple[Point, Point]] = []
    for (cx, cy), part in occupied.items():
        left, top = x + cx * size, y + cy * size
        right, bottom = left + size, top + size
        edges = {
            Direction.NORTH: ((left, top), (right, top)),
            Direction.EAST: ((right, top), (right, bottom)),
            Direction.SOUTH: ((left, bottom), (right, bottom)),
            Direction.WEST: ((left, top), (left, bottom)),
        }
        for side in part.solid_sides:
            neighbour = occupied.get((cx + side.dx, cy + side.dy))
            if neighbour is None or side.opposite not in neighbour.solid_sides:
                segments.append(edges[side])
        if part in (CellShape.HALF_NW, CellShape.HALF_SE):
            segments.append(((left, bottom), (right, top)))
        elif part in (CellShape.HALF_NE, CellShape.HALF_SW):
            segments.append(((left, top), (right, bottom)))
    return segments


# --------------------------------------------------------------------------- Application


class OrapaApp:
    """Traduit les évènements en appels au moteur et dessine l'état de la partie."""

    def __init__(self, screen: pygame.Surface, seed: str, options: GameOptions) -> None:
        self.screen = screen
        self._fonts: dict[int, pygame.font.Font] = {}
        self._hitboxes: list[tuple[pygame.Rect, Action]] = []
        self._mouse: tuple[int, int] = (-1, -1)
        self.form: NewGameForm | None = None
        self.confirmation: Confirmation | None = None
        self.help_open = False
        self.start_game(seed, options)

    def start_game(self, seed: str, options: GameOptions) -> None:
        self.session = GameSession(seed, options)
        self.tool = Tool.PLACE
        self.selected: GemKind | None = self.session.hypothesis.kinds[0]
        self.highlight_turn: int | None = None
        self.history_filter: QueryKind | None = None
        self.color_filter: WaveColor | None = None
        self.scroll = 0
        self.pulse: RayResult | None = None
        self.trace: RayTrace | None = None
        self.animation_time = 0.0
        self.show_all_paths = False
        self.show_hypothesis = True
        self.message = Message("Cliquez sur un point du bord pour émettre une onde.")

    # ------------------------------------------------------------------ Actions de jeu

    def say(self, text: str, color: WaveColor | None = None, tone: RGB = TEXT) -> None:
        self.message = Message(text, color, tone)

    def on_port(self, label: str) -> None:
        if self.session.is_over:
            self.highlight_turn = None
            self._show_trace(label)
            return
        entry, is_new = self.session.fire(label)
        self._focus(entry, is_new)

    def on_probe(self, cell: Coord) -> None:
        entry, is_new = self.session.probe(cell)
        self._focus(entry, is_new)

    def _focus(self, entry: HistoryEntry, is_new: bool) -> None:
        """Met un tour en évidence (nouveau, redemandé ou choisi dans l'historique)."""
        self.highlight_turn = entry.turn
        if is_new:
            self.scroll = 0
        self._scroll_to(entry.turn)
        prefix = f"Tour {entry.turn}" if is_new else f"Déjà connu (tour {entry.turn}, gratuit)"
        if entry.wave is not None:
            self.animation_time = 0.0
            if self.session.is_over:
                self._show_trace(entry.wave.entry)
            else:
                self.pulse = entry.wave
        else:
            self.pulse = None
            self.trace = None
        self.say(f"{prefix} - {entry.summary()}", entry.color)

    def _show_trace(self, label: str) -> None:
        self.trace = self.session.reveal_trace(label)
        self.pulse = None
        self.animation_time = 0.0
        result = self.trace.result
        if result.color is None:
            self.say(f"Trajet depuis {label} : signal absorbé.")
        else:
            self.say(f"Trajet {label} -> {result.exit} : {result.color.label}", result.color)

    def on_board_click(self, cell: Coord, button: int) -> None:
        if self.session.is_over:
            return
        if self.tool is Tool.PROBE:
            if button == 1:
                self.on_probe(cell)
            return
        hypothesis = self.session.hypothesis
        if self.tool is Tool.NOTE:
            if button == 1:
                hypothesis.cycle_note(cell)
            else:
                hypothesis.clear_note(cell)
            return
        placed = hypothesis.piece_at(cell)
        if button == 3:
            if placed is not None:
                hypothesis.remove(placed.kind)
                self.selected = placed.kind
                self.say(f"{placed.spec.label} : retiré du plateau.")
            else:
                self.rotate()
        elif placed is not None:
            hypothesis.remove(placed.kind)
            self.selected = placed.kind
            self.say(f"{placed.spec.label} en main : cliquez pour la reposer.")
        elif self.selected is None:
            self.say("Choisissez d'abord une gemme dans l'inventaire.", tone=MUTED)
        else:
            ghost, fits = hypothesis.preview(self.selected, cell)
            if not fits or not hypothesis.place(ghost):
                self.say("Impossible ici : la gemme en chevaucherait une autre.", tone=DANGER)
                return
            remaining = hypothesis.unplaced()
            self.selected = remaining[0] if remaining else None
            self.say(f"{ghost.spec.label} posé.")

    def _hovered_piece(self) -> Piece | None:
        cell = cell_at(self._mouse)
        if cell is None or self.tool is not Tool.PLACE:
            return None
        return self.session.hypothesis.piece_at(cell)

    def _transform(self, flip: bool) -> None:
        """Pivote ou retourne la gemme survolée, sinon la gemme sélectionnée."""
        if self.session.is_over:
            return
        hovered = self._hovered_piece()
        kind = hovered.kind if hovered is not None else self.selected
        if kind is None:
            return
        hypothesis = self.session.hypothesis
        done = hypothesis.flip(kind) if flip else hypothesis.rotate(kind)
        if done:
            return
        if flip and not GEM_SPECS[kind].flippable:
            self.say("Cette gemme ne peut pas être retournée.", tone=DANGER)
        else:
            self.say("Rotation impossible : il n'y a pas la place.", tone=DANGER)

    def rotate(self) -> None:
        self._transform(flip=False)

    def flip(self) -> None:
        self._transform(flip=True)

    def remove_hovered(self) -> None:
        hovered = self._hovered_piece()
        if hovered is not None and not self.session.is_over:
            self.session.hypothesis.remove(hovered.kind)
            self.selected = hovered.kind

    def select_gem(self, kind: GemKind) -> None:
        self.selected = kind
        self.tool = Tool.PLACE

    def set_tool(self, tool: Tool) -> None:
        if self.session.is_over:
            return
        self.tool = tool
        hints = {
            Tool.PLACE: "Placez vos hypothèses : R pour pivoter, F pour retourner.",
            Tool.PROBE: "Cliquez une case pour demander ce qu'elle contient (1 tour).",
            Tool.NOTE: "Clic : changer l'annotation. Clic droit : l'effacer.",
        }
        self.say(hints[tool], tone=MUTED)

    def ask_submit(self) -> None:
        if self.session.is_over:
            return
        issues = validate_placement(
            self.session.hypothesis.pieces, self.session.options.gem_kinds
        )
        if issues:
            more = f" (+{len(issues) - 1} autre(s))" if len(issues) > 1 else ""
            self.say(f"Proposition irrégulière - {issues[0].message}{more}", tone=DANGER)
            return
        left = self.session.attempts_left
        self.confirmation = Confirmation(
            "Valider la solution ?",
            f"Propositions restantes : {left}. Une erreur en consomme une.",
            self._submit,
        )

    def _submit(self) -> None:
        outcome = self.session.submit()
        self.scroll = 0
        if outcome.correct:
            self._end_game()
            self.say(f"Bravo ! Mine résolue en {len(self.session.history)} tours.", tone=SUCCESS)
        elif self.session.status is GameStatus.LOST:
            self._end_game()
            self.say("Solution incorrecte : partie perdue. Voici la mine.", tone=DANGER)
        else:
            left = self.session.attempts_left
            self.say(f"Solution incorrecte. Propositions restantes : {left}.", tone=DANGER)

    def ask_give_up(self) -> None:
        self.confirmation = Confirmation(
            "Abandonner la partie ?", "La solution sera révélée.", self._give_up
        )

    def _give_up(self) -> None:
        self.session.give_up()
        self._end_game()
        self.say("Partie abandonnée. Cliquez un bord ou l'historique pour voir les trajets.")

    def _end_game(self) -> None:
        self.selected = None
        self.pulse = None
        self.trace = None
        self.highlight_turn = None

    def ask_clear(self) -> None:
        self.confirmation = Confirmation(
            "Tout effacer ?", "Vos gemmes et vos notes seront retirées.", self._clear
        )

    def _clear(self) -> None:
        self.session.hypothesis.clear()
        self.selected = self.session.hypothesis.kinds[0]

    def _unless_confirmed(self, title: str, action: Action) -> None:
        """Demande confirmation seulement si une partie entamée serait perdue."""
        if self.session.history and not self.session.is_over:
            self.confirmation = Confirmation(title, "La partie en cours sera perdue.", action)
        else:
            action()

    def replay(self) -> None:
        seed, options = self.session.seed, self.session.options
        self._unless_confirmed("Rejouer cette seed ?", lambda: self.start_game(seed, options))

    def new_random(self) -> None:
        options = self.session.options
        self._unless_confirmed(
            "Nouvelle mine aléatoire ?", lambda: self.start_game(random_seed(), options)
        )

    def open_form(self) -> None:
        pygame.key.start_text_input()  # garantit la réception des évènements TEXTINPUT
        self.form = NewGameForm(duel=self.session.options.max_attempts == 1)

    def submit_form(self) -> None:
        form = self.form
        if form is None:
            return
        try:
            if form.text.strip():
                seed, options = parse_game_code(form.text, form.options())
            else:
                seed, options = random_seed(), form.options()
        except ValueError as error:
            form.error = str(error)
            return
        self.form = None
        self.start_game(seed, options)

    def paste_into_form(self) -> None:
        if self.form is None:
            return
        lines = paste_from_clipboard().strip().splitlines()
        if lines:
            self.form.text = lines[0].strip()[: MAX_SEED_LENGTH + 3]
            self.form.error = ""
        else:
            self.form.error = (
                "Aucun code saisi." if browser_window() is not None
                else "Presse-papiers vide ou inaccessible."
            )

    def copy_code(self) -> None:
        code = self.session.game_code
        if copy_to_clipboard(code):
            # Le code reste affiché : un navigateur peut refuser la copie sans le signaler.
            self.say(f"Code « {code} » copié dans le presse-papiers.", tone=SUCCESS)
        else:
            self.say(f"Copie impossible ici. Code à noter : {code}", tone=DANGER)

    # ------------------------------------------------------------------ Historique

    def _listed_entries(self) -> list[HistoryEntry]:
        """Tours affichés, du plus récent au plus ancien."""
        return self.session.history.filter(self.history_filter, self.color_filter)[::-1]

    def scroll_history(self, rows: int) -> None:
        last = max(0, len(self._listed_entries()) - VISIBLE_ROWS)
        self.scroll = max(0, min(self.scroll + rows, last))

    def browse_history(self, step: int) -> None:
        entries = self._listed_entries()
        if not entries:
            return
        turns = [e.turn for e in entries]
        if self.highlight_turn in turns:
            index = max(0, min(turns.index(self.highlight_turn) + step, len(turns) - 1))
        else:
            index = 0
        self._focus(entries[index], is_new=False)

    def _scroll_to(self, turn: int) -> None:
        """Fait défiler l'historique pour que le tour ``turn`` soit visible."""
        turns = [e.turn for e in self._listed_entries()]
        if turn not in turns:
            return
        index = turns.index(turn)
        self.scroll = max(min(self.scroll, index), index - VISIBLE_ROWS + 1)

    def set_filter(self, kind: QueryKind | None) -> None:
        self.history_filter = kind
        self.color_filter = None
        self.scroll = 0

    def cycle_color_filter(self) -> None:
        choices: list[WaveColor | None] = [None, *self.session.history.colors_seen()]
        index = choices.index(self.color_filter) if self.color_filter in choices else 0
        self.color_filter = choices[(index + 1) % len(choices)]
        self.history_filter = None
        self.scroll = 0

    # ------------------------------------------------------------------ Évènements

    def handle_event(self, event: pygame.event.Event) -> None:
        if event.type == pygame.MOUSEMOTION:
            self._mouse = event.pos
        elif event.type == pygame.MOUSEBUTTONDOWN and event.button in (1, 3):
            self._mouse = event.pos
            self._click(event.pos, event.button)
        elif event.type == pygame.MOUSEWHEEL:
            self._wheel(event.y)
        elif event.type == pygame.KEYDOWN:
            self._key(event.key, event.mod)
        elif event.type == pygame.TEXTINPUT and self.form is not None:
            typed = "".join(c for c in event.text if c.isprintable())
            self.form.text = (self.form.text + typed)[: MAX_SEED_LENGTH + 3]
            self.form.error = ""

    def _modal_open(self) -> bool:
        return self.help_open or self.form is not None or self.confirmation is not None

    def _click(self, pos: tuple[int, int], button: int) -> None:
        for rect, action in reversed(self._hitboxes):
            if rect.collidepoint(pos):
                if button == 1:
                    # Les zones sont recalculées au prochain affichage.
                    self._hitboxes = []
                    action()
                return
        cell = cell_at(pos)
        if cell is not None and not self._modal_open():
            self.on_board_click(cell, button)

    def _wheel(self, amount: int) -> None:
        if self._modal_open() or amount == 0:
            return
        if self._mouse[0] >= PANEL_X:
            self.scroll_history(-amount)
        elif self.tool is Tool.PLACE and cell_at(self._mouse) is not None:
            self.rotate()

    def _confirm(self) -> None:
        pending, self.confirmation = self.confirmation, None
        if pending is not None:
            pending.on_confirm()

    def _key(self, key: int, mod: int) -> None:
        confirm_keys = (pygame.K_RETURN, pygame.K_KP_ENTER)
        if self.form is not None:
            if key == pygame.K_ESCAPE:
                self.form = None
            elif key in confirm_keys:
                self.submit_form()
            elif key == pygame.K_BACKSPACE:
                self.form.text = self.form.text[:-1]
                self.form.error = ""
            elif key == pygame.K_v and mod & (pygame.KMOD_CTRL | pygame.KMOD_META):
                self.paste_into_form()
        elif self.confirmation is not None:
            if key == pygame.K_ESCAPE:
                self.confirmation = None
            elif key in confirm_keys:
                self._confirm()
        elif self.help_open:
            if key in (pygame.K_ESCAPE, pygame.K_h):
                self.help_open = False
        else:
            shortcuts: dict[int, Action] = {
                pygame.K_r: self.rotate,
                pygame.K_f: self.flip,
                pygame.K_g: lambda: self.set_tool(Tool.PLACE),
                pygame.K_s: lambda: self.set_tool(Tool.PROBE),
                pygame.K_n: lambda: self.set_tool(Tool.NOTE),
                pygame.K_h: self._open_help,
                pygame.K_UP: lambda: self.browse_history(-1),
                pygame.K_DOWN: lambda: self.browse_history(1),
                pygame.K_DELETE: self.remove_hovered,
                pygame.K_BACKSPACE: self.remove_hovered,
                pygame.K_ESCAPE: self._deselect,
            }
            if key in shortcuts:
                shortcuts[key]()

    def _open_help(self) -> None:
        self.help_open = True

    def _deselect(self) -> None:
        self.selected = None
        self.highlight_turn = None
        self.trace = None

    def update(self, dt: float) -> None:
        self.animation_time += dt
        if self.pulse is not None and self.animation_time > PULSE_SECONDS:
            self.pulse = None

    # ------------------------------------------------------------------ Primitives de dessin

    def _font(self, size: int) -> pygame.font.Font:
        if size not in self._fonts:
            self._fonts[size] = pygame.font.Font(None, size)
        return self._fonts[size]

    def _text(
        self,
        text: str,
        pos: Point,
        size: int = 22,
        color: RGB = TEXT,
        anchor: str = "topleft",
    ) -> None:
        image = self._font(size).render(text, True, color)
        self.screen.blit(image, image.get_rect(**{anchor: (int(pos[0]), int(pos[1]))}))

    def _wrap(self, text: str, size: int, width: int) -> list[str]:
        lines: list[str] = []
        line = ""
        for word in text.split():
            candidate = f"{line} {word}".strip()
            if line and self._font(size).size(candidate)[0] > width:
                lines.append(line)
                line = word
            else:
                line = candidate
        return [*lines, line] if line else lines

    def _button(
        self,
        rect: pygame.Rect,
        label: str,
        action: Action,
        active: bool = False,
        fill: RGB | None = None,
        size: int = 22,
    ) -> None:
        hovered = rect.collidepoint(self._mouse)
        base = fill or (ACCENT if active else BUTTON)
        if hovered:
            base = (
                min(255, base[0] + 22),
                min(255, base[1] + 20),
                min(255, base[2] + 26),
            )
        pygame.draw.rect(self.screen, base, rect, border_radius=7)
        self._text(label, rect.center, size, readable_on(base), "center")
        self._hitboxes.append((rect, action))

    def _swatch(self, color: WaveColor | None, center: Point, radius: int = 9) -> None:
        """Pastille de couleur ; ``None`` désigne un signal absorbé."""
        x, y = center
        if color is None:
            pygame.draw.circle(self.screen, WAVE_RGB[WaveColor.BLACK], center, radius)
            half = radius * 0.5
            pygame.draw.line(self.screen, DANGER, (x - half, y - half), (x + half, y + half), 3)
            pygame.draw.line(self.screen, DANGER, (x - half, y + half), (x + half, y - half), 3)
        elif color is WaveColor.TRANSPARENT:
            pygame.draw.circle(self.screen, WAVE_RGB[color], center, radius, 2)
        else:
            pygame.draw.circle(self.screen, WAVE_RGB[color], center, radius)
            pygame.draw.circle(self.screen, MUTED, center, radius, 1)

    def _arrow(self, x: float, y: float, color: RGB = MUTED) -> None:
        pygame.draw.line(self.screen, color, (x, y), (x + 16, y), 2)
        pygame.draw.polygon(self.screen, color, [(x + 20, y), (x + 13, y - 5), (x + 13, y + 5)])

    def _gem(
        self,
        kind: GemKind,
        shape: Shape,
        x: float,
        y: float,
        size: float,
        alpha: int = 255,
        outline: RGB | None = None,
        width: int = 2,
    ) -> None:
        layer = pygame.Surface(
            (int(shape.width * size) + 6, int(shape.height * size) + 6), pygame.SRCALPHA
        )
        fill = GEM_RGB[kind]
        for cx, cy, part in shape.cells:
            polygon = cell_polygon(3 + cx * size, 3 + cy * size, size, part)
            pygame.draw.polygon(layer, (*fill, alpha), polygon)
            if kind is GemKind.DIAMOND:  # facettes : la gemme est transparente
                center_x = sum(p[0] for p in polygon) / len(polygon)
                center_y = sum(p[1] for p in polygon) / len(polygon)
                for corner in polygon:
                    pygame.draw.line(layer, (255, 255, 255, alpha), (center_x, center_y), corner, 1)
        if outline is None:
            outline = MUTED if kind is GemKind.BLACK_BODY else DARK_TEXT
        for start, end in outline_segments(shape, 3, 3, size):
            pygame.draw.line(layer, outline, start, end, width)
        self.screen.blit(layer, (int(x) - 3, int(y) - 3))

    # ------------------------------------------------------------------ Affichage

    def draw(self) -> None:
        self._hitboxes = []
        self.screen.fill(BG)
        pygame.draw.rect(self.screen, PANEL, pygame.Rect(PANEL_X, 0, WINDOW_SIZE[0] - PANEL_X, 800))
        self._draw_header()
        self._draw_board()
        self._draw_ports()
        self._draw_pulse()
        self._draw_tools()
        self._draw_message()
        self._draw_seed()
        self._draw_inventory()
        self._draw_history()
        self._draw_bottom_bar()
        if self._modal_open():
            self._hitboxes = []  # une fenêtre ouverte bloque le reste
            shade = pygame.Surface(WINDOW_SIZE, pygame.SRCALPHA)
            shade.fill((8, 6, 12, 200))
            self.screen.blit(shade, (0, 0))
            if self.form is not None:
                self._draw_form(self.form)
            elif self.confirmation is not None:
                self._draw_confirmation(self.confirmation)
            else:
                self._draw_help()

    def _draw_header(self) -> None:
        self._text("Amora Pine", (24, 16), 48, ACCENT)
        status = self.session.status
        if status is GameStatus.PLAYING:
            line = (
                f"Tour {len(self.session.history) + 1}    "
                f"Propositions restantes : {self.session.attempts_left}"
            )
            color = TEXT
        else:
            line = "Partie gagnée !" if status is GameStatus.WON else "Partie perdue"
            color = SUCCESS if status is GameStatus.WON else DANGER
        self._text(line, (732, 28), 26, color, "topright")

    def _draw_board(self) -> None:
        area = pygame.Rect(BOARD_X, BOARD_Y, BOARD_W, BOARD_H)
        pygame.draw.rect(self.screen, BOARD_BG, area)
        for col in range(BOARD_WIDTH + 1):
            x = BOARD_X + col * CELL
            pygame.draw.line(self.screen, GRID, (x, BOARD_Y), (x, BOARD_Y + BOARD_H))
        for row in range(BOARD_HEIGHT + 1):
            y = BOARD_Y + row * CELL
            pygame.draw.line(self.screen, GRID, (BOARD_X, y), (BOARD_X + BOARD_W, y))
        if self.session.is_over:
            self._draw_solution()
        else:
            self._draw_hypothesis()
        self._draw_probes()
        if self.session.is_over:
            self._draw_paths()
        else:
            self._draw_ghost()

    def _draw_piece(self, piece: Piece, alpha: int = 255) -> None:
        self._gem(piece.kind, piece.shape, *cell_origin(piece.origin), CELL, alpha)

    def _draw_outline(self, piece: Piece, color: RGB, width: int = 3) -> None:
        x, y = cell_origin(piece.origin)
        for start, end in outline_segments(piece.shape, x, y, CELL):
            pygame.draw.line(self.screen, color, start, end, width)

    def _draw_hypothesis(self) -> None:
        hypothesis = self.session.hypothesis
        for piece in hypothesis.pieces:
            self._draw_piece(piece, 225)
        flagged = {kind for issue in hypothesis.issues() for kind in issue.kinds}
        for piece in hypothesis.pieces:
            if piece.kind in flagged:
                self._draw_outline(piece, DANGER, 4)
        for cell, mark in hypothesis.notes().items():
            x, y = cell_origin(cell)
            center = (x + CELL // 2, y + CELL // 2)
            if mark is NoteMark.EMPTY:
                for dx in (-9, 9):
                    pygame.draw.line(
                        self.screen,
                        MUTED,
                        (center[0] - dx, center[1] - 9),
                        (center[0] + dx, center[1] + 9),
                        3,
                    )
            elif mark is NoteMark.MAYBE:
                pygame.draw.circle(self.screen, DARK_TEXT, center, 13)
                self._text("?", center, 30, ACCENT, "center")
            else:
                pygame.draw.circle(self.screen, DARK_TEXT, center, 13)
                pygame.draw.circle(self.screen, NOTE_RGB[mark], center, 11, 5)

    def _draw_solution(self) -> None:
        for piece in self.session.solution().pieces:
            self._draw_piece(piece)
        if self.show_hypothesis:
            for piece in self.session.hypothesis.pieces:
                self._draw_outline(piece, ACCENT)

    def _draw_probes(self) -> None:
        """Réponses certaines aux cases interrogées (petit carré en haut à gauche)."""
        for cell, content in self.session.history.probed_cells().items():
            x, y = cell_origin(cell)
            badge = pygame.Rect(x + 4, y + 4, 16, 16)
            pygame.draw.rect(self.screen, DARK_TEXT, badge.inflate(4, 4), border_radius=4)
            if content is CellContent.EMPTY:
                pygame.draw.line(self.screen, TEXT, (x + 7, y + 7), (x + 16, y + 16), 2)
                pygame.draw.line(self.screen, TEXT, (x + 7, y + 16), (x + 16, y + 7), 2)
            else:
                pygame.draw.rect(self.screen, CONTENT_RGB[content], badge, border_radius=3)
                if content is CellContent.ABSORBED:
                    pygame.draw.rect(self.screen, DANGER, badge, 2, border_radius=3)
        entry = self._highlighted()
        if entry is not None and entry.cell is not None:
            x, y = cell_origin(entry.cell.cell)
            pygame.draw.rect(self.screen, ACCENT, pygame.Rect(x, y, CELL + 1, CELL + 1), 4)

    def _draw_ghost(self) -> None:
        cell = cell_at(self._mouse)
        if cell is None or self._modal_open():
            return
        x, y = cell_origin(cell)
        if self.tool is not Tool.PLACE:
            color = EXIT_MARK if self.tool is Tool.PROBE else MUTED
            pygame.draw.rect(self.screen, color, pygame.Rect(x, y, CELL + 1, CELL + 1), 3)
            return
        placed = self.session.hypothesis.piece_at(cell)
        if placed is not None:
            self._draw_outline(placed, ACCENT, 4)
        elif self.selected is not None:
            ghost, fits = self.session.hypothesis.preview(self.selected, cell)
            self._gem(
                ghost.kind,
                ghost.shape,
                *cell_origin(ghost.origin),
                CELL,
                alpha=120,
                outline=SUCCESS if fits else DANGER,
                width=3,
            )

    def _draw_paths(self) -> None:
        if self.show_all_paths:
            for entry in self.session.history:
                if entry.wave is not None:
                    self._draw_path(self.session.reveal_trace(entry.wave.entry), None, 3)
        if self.trace is not None:
            self._draw_path(self.trace, self.animation_time * PATH_CELLS_PER_SECOND * CELL, 5)

    def _draw_path(self, trace: RayTrace, reach: float | None, width: int) -> None:
        """Dessine le trajet jusqu'à la distance ``reach`` en pixels (None : en entier)."""
        points: list[Point] = [
            (BOARD_X + p.x * CELL, BOARD_Y + p.y * CELL) for p in trace.path
        ]
        left = math.inf if reach is None else reach
        head = points[0]
        for index in range(len(points) - 1):
            if left <= 0:
                break
            (x0, y0), (x1, y1) = points[index], points[index + 1]
            length = math.hypot(x1 - x0, y1 - y0)
            share = 1.0 if length == 0 else min(1.0, left / length)
            head = (x0 + (x1 - x0) * share, y0 + (y1 - y0) * share)
            color = WAVE_RGB[trace.path[index].color]
            edge = TEXT if readable_on(color) == TEXT else DARK_TEXT
            pygame.draw.line(self.screen, edge, (x0, y0), head, width + 4)
            pygame.draw.line(self.screen, color, (x0, y0), head, width)
            pygame.draw.circle(self.screen, color, (x0, y0), width // 2 + 1)
            left -= length
        if reach is not None and left <= 0:
            pygame.draw.circle(self.screen, ACCENT, head, 7)
        elif trace.result.absorbed:
            self._swatch(None, points[-1], 10)

    def _highlighted(self) -> HistoryEntry | None:
        if self.highlight_turn is None:
            return None
        return self.session.history.get(self.highlight_turn)

    def _draw_ports(self) -> None:
        highlighted = self._highlighted()
        wave = highlighted.wave if highlighted is not None else None
        for port in PORTS:
            rect = port_rect(port)
            known = self.session.history.wave_at_port(port.label)
            fill: RGB = BUTTON_HOVER if rect.collidepoint(self._mouse) else BUTTON
            if known is not None and known.wave is not None:
                color = known.wave.color
                if color is None:
                    fill = WAVE_RGB[WaveColor.BLACK]
                elif color is not WaveColor.TRANSPARENT:
                    fill = WAVE_RGB[color]
            pygame.draw.rect(self.screen, fill, rect, border_radius=8)
            if known is not None:
                absorbed = known.wave is not None and known.wave.absorbed
                pygame.draw.rect(
                    self.screen, DANGER if absorbed else TEXT, rect, 2, border_radius=8
                )
            self._text(port.label, (rect.centerx, rect.centery + 3), 24, readable_on(fill), "center")
            if known is not None:
                self._text(
                    str(known.turn), (rect.x + 4, rect.y + 2), 15, readable_on(fill), "topleft"
                )
            if wave is not None and port.label in (wave.entry, wave.exit):
                mark = ACCENT if port.label == wave.entry else EXIT_MARK
                pygame.draw.rect(self.screen, mark, rect.inflate(8, 8), 4, border_radius=11)
            self._hitboxes.append((rect, partial(self.on_port, port.label)))

    def _draw_pulse(self) -> None:
        """Retour visuel d'un tir sans rien révéler de l'intérieur de la mine."""
        result = self.pulse
        if result is None:
            return
        progress = min(1.0, self.animation_time / PULSE_SECONDS)
        incoming = progress < 0.5
        local = progress * 2 if incoming else progress * 2 - 1
        label = result.entry if incoming or result.exit is None else result.exit
        port = next(p for p in PORTS if p.label == label)
        start = port_rect(port).center
        inward = port.direction
        depth = PORT_SIZE / 2 + PORT_GAP + CELL * 0.6
        travel = local if incoming else 1 - local
        if not incoming and result.exit is None:
            travel = 1.0  # le signal ne revient pas
        dot = (start[0] + inward.dx * depth * travel, start[1] + inward.dy * depth * travel)
        color = WAVE_RGB[WaveColor.TRANSPARENT]
        if not incoming:
            color = DANGER if result.color is None else WAVE_RGB[result.color]
        layer = pygame.Surface(WINDOW_SIZE, pygame.SRCALPHA)
        fade = int(230 * (1 - local))
        if not incoming and result.color is None:
            pygame.draw.circle(layer, (*color, 220), dot, int(4 + 34 * (1 - local)), 5)
        else:
            pygame.draw.circle(layer, (*color, fade), dot, int(10 + 34 * local), 4)
            pygame.draw.circle(layer, (*DARK_TEXT, 255), dot, 11)
            pygame.draw.circle(layer, (*color, 255), dot, 8)
        self.screen.blit(layer, (0, 0))

    def _draw_tools(self) -> None:
        if self.session.is_over:
            hint = "Cliquez un point du bord pour voir le trajet."
            self._text(hint, (48, 663), 22, MUTED, "midleft")
            self._button(pygame.Rect(612, 644, 120, 38), "Aide (H)", self._open_help)
            return
        x = 48
        for tool, width in ((Tool.PLACE, 214), (Tool.PROBE, 200), (Tool.NOTE, 134)):
            self._button(
                pygame.Rect(x, 644, width, 38),
                tool.value,
                partial(self.set_tool, tool),
                active=self.tool is tool,
            )
            x += width + 8
        self._button(pygame.Rect(x, 644, 732 - x, 38), "Aide (H)", self._open_help)

    def _draw_message(self) -> None:
        box = pygame.Rect(48, 694, 684, 90)
        pygame.draw.rect(self.screen, PANEL, box, border_radius=10)
        left = box.x + 18
        message = self.message
        if message.color is not None:
            self._swatch(message.color, (box.x + 30, box.centery), 15)
            left = box.x + 58
        lines = self._wrap(message.text, 26, box.right - left - 14)[:3]
        top = box.centery - len(lines) * 12
        for index, line in enumerate(lines):
            self._text(line, (left, top + index * 24 + 4), 26, message.tone)

    def _draw_seed(self) -> None:
        options = self.session.options
        extras = [
            name
            for name, used in (("Diamant", options.diamond), ("Corps noir", options.black_body))
            if used
        ]
        summary = " + ".join(extras) if extras else "Partie de base"
        if options.max_attempts == 1:
            summary += " - duel"
        self._text("Code de partie (seed)", (SIDE_X, 12), 20, MUTED)
        self._text(summary, (SIDE_X + SIDE_W, 12), 20, MUTED, "topright")
        code = self.session.game_code
        size = 40
        while size > 18 and self._font(size).size(code)[0] > SIDE_W:
            size -= 2
        self._text(code, (SIDE_X, 32), size, ACCENT)
        x = SIDE_X
        for label, width, action in (
            ("Copier", 96, self.copy_code),
            ("Rejouer", 100, self.replay),
            ("Saisir une seed", 160, self.open_form),
            ("Aléatoire", 108, self.new_random),
        ):
            self._button(pygame.Rect(x, 66, width, 32), label, action)
            x += width + 8

    def _draw_inventory(self) -> None:
        hypothesis = self.session.hypothesis
        total = len(hypothesis.kinds)
        self._text("Inventaire des gemmes", (SIDE_X, 109), 26)
        placed = total - len(hypothesis.unplaced())
        self._text(f"{placed}/{total} placées", (SIDE_X + SIDE_W, 111), 22, MUTED, "topright")
        for index, kind in enumerate(hypothesis.kinds):
            tile = pygame.Rect(
                SIDE_X + (index % 4) * 124, 132 + (index // 4) * 84, 116, 76
            )
            on_board = hypothesis.piece(kind) is not None
            pygame.draw.rect(self.screen, BG if on_board else BUTTON, tile, border_radius=8)
            if kind is self.selected:
                pygame.draw.rect(self.screen, ACCENT, tile, 3, border_radius=8)
            shape = shape_of(kind, hypothesis.orientation(kind))
            size = min(18.0, 50 / shape.height, 96 / shape.width)
            self._gem(
                kind,
                shape,
                tile.centerx - shape.width * size / 2,
                tile.y + 30 - shape.height * size / 2,
                size,
                alpha=90 if on_board else 255,
                width=1,
            )
            self._text(
                GEM_SPECS[kind].short_label,
                (tile.centerx, tile.bottom - 10),
                19,
                MUTED if on_board else TEXT,
                "center",
            )
            if not self.session.is_over:
                self._hitboxes.append((tile, partial(self.select_gem, kind)))
        x = SIDE_X
        for label, width, action in (
            ("Pivoter (R)", 150, self.rotate),
            ("Retourner (F)", 160, self.flip),
            ("Tout effacer", 162, self.ask_clear),
        ):
            if not self.session.is_over:
                self._button(pygame.Rect(x, 300, width, 30), label, action, size=21)
            x += width + 8
        if self.session.is_over:
            self._text("Contours dorés : votre hypothèse.", (SIDE_X, 308), 20, MUTED)
            return
        issues = hypothesis.issues()
        if issues:
            self._text(self._wrap(issues[0].message, 19, SIDE_W)[0], (SIDE_X, 338), 19, DANGER)
        else:
            self._text("Placement conforme aux règles.", (SIDE_X, 338), 19, MUTED)

    def _draw_history(self) -> None:
        self._text("Historique", (SIDE_X, 364), 26)
        x = SIDE_X + 112
        for label, width, kind in (
            ("Tout", 56, None),
            ("Ondes", 70, QueryKind.WAVE),
            ("Cases", 66, QueryKind.CELL),
        ):
            active = self.history_filter is kind and self.color_filter is None
            self._button(
                pygame.Rect(x, 358, width, 28),
                label,
                partial(self.set_filter, kind),
                active=active,
                size=20,
            )
            x += width + 6
        color = self.color_filter
        self._button(
            pygame.Rect(x, 358, SIDE_X + SIDE_W - x, 28),
            f"Couleur : {color.label if color else 'toutes'}",
            self.cycle_color_filter,
            active=color is not None,
            size=20,
        )

        box = pygame.Rect(SIDE_X, HISTORY_Y, SIDE_W, VISIBLE_ROWS * ROW_H)
        pygame.draw.rect(self.screen, BG, box, border_radius=8)
        entries = self._listed_entries()
        if not entries:
            self._text("Aucun tour à afficher.", box.center, 22, MUTED, "center")
            return
        for row, entry in enumerate(entries[self.scroll : self.scroll + VISIBLE_ROWS]):
            rect = pygame.Rect(box.x, box.y + row * ROW_H, box.width, ROW_H)
            self._draw_history_row(rect, entry)
            self._hitboxes.append((rect, partial(self._pick_entry, entry)))
        if len(entries) > VISIBLE_ROWS:  # ascenseur
            height = box.height * VISIBLE_ROWS / len(entries)
            top = box.y + box.height * self.scroll / len(entries)
            pygame.draw.rect(
                self.screen, MUTED, pygame.Rect(box.right - 5, top, 4, height), border_radius=2
            )

    def _pick_entry(self, entry: HistoryEntry) -> None:
        if self.highlight_turn == entry.turn:
            self.highlight_turn = None
            self.trace = None
        else:
            self._focus(entry, is_new=False)

    def _draw_history_row(self, rect: pygame.Rect, entry: HistoryEntry) -> None:
        if entry.turn == self.highlight_turn:
            pygame.draw.rect(self.screen, BUTTON_HOVER, rect, border_radius=6)
        elif rect.collidepoint(self._mouse):
            pygame.draw.rect(self.screen, BUTTON, rect, border_radius=6)
        middle = rect.centery
        self._text(f"#{entry.turn}", (rect.x + 10, middle), 21, MUTED, "midleft")
        if entry.wave is not None:
            self._text(entry.wave.entry, (rect.x + 76, middle), 23, ACCENT, "center")
            self._arrow(rect.x + 98, middle)
            self._text(
                entry.wave.exit or "-", (rect.x + 142, middle), 23, EXIT_MARK, "center"
            )
            self._swatch(entry.wave.color, (rect.x + 188, middle))
            name = entry.wave.color.label if entry.wave.color else "Absorbé"
        elif entry.cell is not None:
            self._text(f"Case {entry.cell.cell.label}", (rect.x + 60, middle), 22, TEXT, "midleft")
            content = entry.cell.content
            if content is not CellContent.EMPTY:
                badge = pygame.Rect(rect.x + 180, middle - 8, 16, 16)
                pygame.draw.rect(self.screen, CONTENT_RGB[content], badge, border_radius=3)
                pygame.draw.rect(self.screen, MUTED, badge, 1, border_radius=3)
            name = content.label
        else:
            self._text("Proposition", (rect.x + 60, middle), 22, TEXT, "midleft")
            name = "correcte" if entry.proposal_correct else "incorrecte"
        self._text(name, (rect.x + 206, middle), 21, TEXT, "midleft")
        self._text(
            entry.timestamp.strftime("%H:%M:%S"),
            (rect.right - 12, middle),
            19,
            MUTED,
            "midright",
        )

    def _draw_bottom_bar(self) -> None:
        if not self.session.is_over:
            self._button(
                pygame.Rect(SIDE_X, 728, 300, 52),
                "Valider la solution",
                self.ask_submit,
                fill=SUCCESS,
                size=30,
            )
            self._button(
                pygame.Rect(SIDE_X + 312, 728, 176, 52), "Abandonner", self.ask_give_up
            )
            return
        self._button(
            pygame.Rect(SIDE_X, 728, 168, 52), "Nouvelle partie", self.new_random, fill=SUCCESS
        )
        self._button(
            pygame.Rect(SIDE_X + 176, 728, 156, 52),
            "Mon hypothèse",
            self._toggle_hypothesis,
            active=self.show_hypothesis,
        )
        self._button(
            pygame.Rect(SIDE_X + 340, 728, 148, 52),
            "Tous les trajets",
            self._toggle_paths,
            active=self.show_all_paths,
        )

    def _toggle_hypothesis(self) -> None:
        self.show_hypothesis = not self.show_hypothesis

    def _toggle_paths(self) -> None:
        self.show_all_paths = not self.show_all_paths

    # ------------------------------------------------------------------ Fenêtres

    def _window(self, width: int, height: int, title: str) -> pygame.Rect:
        box = pygame.Rect(0, 0, width, height)
        box.center = (WINDOW_SIZE[0] // 2, WINDOW_SIZE[1] // 2)
        pygame.draw.rect(self.screen, PANEL, box, border_radius=14)
        pygame.draw.rect(self.screen, ACCENT, box, 2, border_radius=14)
        self._text(title, (box.centerx, box.y + 34), 38, ACCENT, "center")
        return box

    def _checkbox(self, pos: tuple[int, int], label: str, checked: bool, action: Action) -> None:
        square = pygame.Rect(pos[0], pos[1], 24, 24)
        pygame.draw.rect(self.screen, BG, square, border_radius=5)
        pygame.draw.rect(self.screen, MUTED, square, 2, border_radius=5)
        if checked:
            pygame.draw.rect(self.screen, ACCENT, square.inflate(-10, -10), border_radius=3)
        self._text(label, (square.right + 12, square.centery), 24, TEXT, "midleft")
        self._hitboxes.append((pygame.Rect(pos[0], pos[1], 440, 24), action))

    def _draw_form(self, form: NewGameForm) -> None:
        box = self._window(560, 420, "Nouvelle partie")
        x = box.x + 40
        self._text("Seed ou code reçu d'un ami (vide : au hasard)", (x, box.y + 68), 22, MUTED)
        field = pygame.Rect(x, box.y + 92, 370, 40)
        pygame.draw.rect(self.screen, BG, field, border_radius=7)
        pygame.draw.rect(self.screen, ACCENT, field, 2, border_radius=7)
        size = 30
        while size > 16 and self._font(size).size(form.text)[0] > field.width - 24:
            size -= 2
        self._text(form.text, (field.x + 10, field.centery), size, TEXT, "midleft")
        caret = field.x + 11 + self._font(size).size(form.text)[0]
        pygame.draw.line(self.screen, ACCENT, (caret, field.y + 9), (caret, field.bottom - 9), 2)
        self._button(
            pygame.Rect(field.right + 10, field.y, 100, 40), "Coller", self.paste_into_form
        )

        # Un suffixe « #D / #N » dans le code l'emporte sur les cases à cocher.
        diamond, black_body, forced = form.diamond, form.black_body, False
        if "#" in form.text:
            try:
                low = parse_game_code(form.text, GameOptions())[1]
                high = parse_game_code(form.text, GameOptions(True, True))[1]
                if low == high:
                    diamond, black_body, forced = low.diamond, low.black_body, True
            except ValueError:
                pass

        def toggle(name: str) -> None:
            setattr(form, name, not getattr(form, name))

        self._checkbox(
            (x, box.y + 156), "Extension Diamant", diamond, lambda: toggle("diamond")
        )
        self._checkbox(
            (x, box.y + 192), "Extension Corps noir", black_body, lambda: toggle("black_body")
        )
        self._checkbox(
            (x, box.y + 228),
            "Duel : une seule proposition (sinon deux)",
            form.duel,
            lambda: toggle("duel"),
        )
        if forced:
            self._text("Extensions fixées par le code saisi.", (x, box.y + 266), 20, MUTED)
        if form.error:
            self._text(form.error, (x, box.y + 292), 21, DANGER)
        self._button(
            pygame.Rect(box.x + 40, box.bottom - 74, 230, 46),
            "Annuler",
            self._close_form,
        )
        self._button(
            pygame.Rect(box.right - 270, box.bottom - 74, 230, 46),
            "Lancer",
            self.submit_form,
            fill=SUCCESS,
        )

    def _close_form(self) -> None:
        self.form = None

    def _draw_confirmation(self, pending: Confirmation) -> None:
        box = self._window(560, 220, pending.title)
        self._text(pending.text, (box.centerx, box.y + 90), 24, TEXT, "center")
        self._button(
            pygame.Rect(box.x + 40, box.bottom - 74, 230, 46), "Annuler", self._cancel
        )
        self._button(
            pygame.Rect(box.right - 270, box.bottom - 74, 230, 46),
            "Confirmer",
            self._confirm,
            fill=SUCCESS,
        )

    def _cancel(self) -> None:
        self.confirmation = None

    def _draw_help(self) -> None:
        box = self._window(1040, 660, "Aide")
        left = box.x + 36
        self._text("Règles essentielles", (left, box.y + 74), 28, ACCENT)
        for index, line in enumerate(HELP_RULES):
            self._text(line, (left, box.y + 108 + index * 28), 22)
        self._text("Commandes", (left, box.y + 352), 28, ACCENT)
        for index, line in enumerate(HELP_CONTROLS):
            self._text(line, (left, box.y + 386 + index * 28), 22)

        right = box.x + 620
        self._text("Mélange des couleurs", (right, box.y + 74), 28, ACCENT)
        self._text("Gemmes touchées", (right, box.y + 106), 20, MUTED)
        self._text("Onde", (right + 150, box.y + 106), 20, MUTED)
        for index, (pigments, result) in enumerate(self._mixes()):
            y = box.y + 140 + index * 29
            for slot, pigment in enumerate(pigments):
                self._swatch(PIGMENT_COLOR[pigment], (right + 10 + slot * 24, y))
            self._arrow(right + 112, y)
            self._swatch(result, (right + 160, y))
            self._text(result.label, (right + 178, y), 21, TEXT, "midleft")
        self._button(
            pygame.Rect(box.right - 200, box.bottom - 62, 164, 40), "Fermer", self._close_help
        )

    def _mixes(self) -> Sequence[tuple[tuple[Pigment, ...], WaveColor]]:
        order = list(Pigment)
        mixes = [
            (tuple(sorted(pigments, key=order.index)), result)
            for pigments, result in COLOR_MIX.items()
            if pigments
        ]
        return sorted(mixes, key=lambda m: (len(m[0]), [order.index(p) for p in m[0]]))

    def _close_help(self) -> None:
        self.help_open = False
