"""Moteur de règles d'Amora Pine : déterministe et totalement indépendant de Pygame."""

from __future__ import annotations

import random
import re
import secrets
import unicodedata
from dataclasses import replace
from datetime import datetime
from functools import lru_cache
from itertools import combinations, product
from types import MappingProxyType
from typing import Final, Iterable, Mapping, Sequence, TypeVar

from history import Clock, History, HistoryEntry
from models import (
    BOARD_HEIGHT,
    BOARD_WIDTH,
    GEM_SPECS,
    PORT_BY_LABEL,
    PORTS,
    Board,
    CellAnswer,
    CellContent,
    CellShape,
    Coord,
    Direction,
    GameOptions,
    GameStatus,
    GemKind,
    IssueCode,
    NoteMark,
    Orientation,
    PathPoint,
    Piece,
    Pigment,
    PlacementIssue,
    RayResult,
    RayTrace,
    SubmitOutcome,
    WaveColor,
    shape_of,
)

T = TypeVar("T")

# --------------------------------------------------------------------------- Couleurs

_R, _Y, _B, _W = Pigment.RED, Pigment.YELLOW, Pigment.BLUE, Pigment.WHITE

COLOR_MIX: Final[Mapping[frozenset[Pigment], WaveColor]] = MappingProxyType(
    {
        frozenset(): WaveColor.TRANSPARENT,
        frozenset({_R}): WaveColor.RED,
        frozenset({_Y}): WaveColor.YELLOW,
        frozenset({_B}): WaveColor.BLUE,
        frozenset({_W}): WaveColor.WHITE,
        frozenset({_R, _W}): WaveColor.PINK,
        frozenset({_Y, _W}): WaveColor.LIGHT_YELLOW,
        frozenset({_B, _W}): WaveColor.LIGHT_BLUE,
        frozenset({_R, _Y}): WaveColor.ORANGE,
        frozenset({_R, _B}): WaveColor.VIOLET,
        frozenset({_Y, _B}): WaveColor.GREEN,
        frozenset({_R, _Y, _W}): WaveColor.LIGHT_ORANGE,
        frozenset({_R, _B, _W}): WaveColor.LIGHT_VIOLET,
        frozenset({_Y, _B, _W}): WaveColor.LIGHT_GREEN,
        frozenset({_R, _Y, _B}): WaveColor.BLACK,
        frozenset({_R, _Y, _B, _W}): WaveColor.GRAY,
    }
)


def mix_colors(pigments: Iterable[Pigment]) -> WaveColor:
    """Chaque couleur ne compte qu'une fois, quel que soit l'ordre des contacts."""
    return COLOR_MIX[frozenset(pigments)]


# --------------------------------------------------------------------------- Seeds

SEED_ALPHABET: Final = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"  # sans 0/O ni 1/I/L
MAX_SEED_LENGTH: Final = 32
_CODE_PATTERN: Final = re.compile(r"^(?P<seed>.*?)(?:#(?P<flags>[DN]+))?$", re.DOTALL)


def random_seed(length: int = 6) -> str:
    return "".join(secrets.choice(SEED_ALPHABET) for _ in range(length))


def normalize_seed(seed: str | int) -> str:
    """Forme canonique, pour qu'une seed recopiée donne toujours la même mine.

    Ignore les espaces autour, les caractères invisibles (marque d'ordre des octets d'un
    presse-papiers, par exemple), la casse et la façon d'encoder les accents.
    """
    visible = "".join(c for c in str(seed) if c.isprintable())
    text = unicodedata.normalize("NFC", visible).strip().upper()
    if not text:
        raise ValueError("La seed ne peut pas être vide.")
    return text


def format_game_code(seed: str | int, options: GameOptions) -> str:
    """Code à partager : la seed, suivie des extensions (« #D », « #N » ou « #DN »)."""
    flags = ("D" if options.diamond else "") + ("N" if options.black_body else "")
    return normalize_seed(seed) + (f"#{flags}" if flags else "")


def parse_game_code(code: str, default: GameOptions = GameOptions()) -> tuple[str, GameOptions]:
    """Lit un code de partie. Sans suffixe, les options ``default`` sont conservées."""
    match = _CODE_PATTERN.match(normalize_seed(code))
    assert match is not None  # le motif accepte toute chaîne
    seed = normalize_seed(match["seed"])
    flags = match["flags"]
    if flags is None:
        return seed, default
    return seed, replace(default, diamond="D" in flags, black_body="N" in flags)


# --------------------------------------------------------------------------- Ondes


def _edge_midpoint(cell: Coord, side: Direction) -> tuple[float, float]:
    return cell.col + 0.5 + side.dx * 0.5, cell.row + 0.5 + side.dy * 0.5


def _exit_label(outside: Coord) -> str:
    """Point de sortie correspondant à la case située juste hors du plateau."""
    if outside.row < 0:
        return str(outside.col + 1)
    if outside.row >= BOARD_HEIGHT:
        return chr(ord("I") + outside.col)
    if outside.col < 0:
        return chr(ord("A") + outside.row)
    return str(BOARD_WIDTH + outside.row + 1)


def _other_open_side(shape: CellShape, side: Direction) -> Direction:
    """Sur un demi-carré, la diagonale renvoie vers l'autre côté libre (virage à 90°)."""
    return next(d for d in Direction if d not in shape.solid_sides and d is not side)


def trace_ray(board: Board, entry: str) -> RayTrace:
    """Suit une onde case par case, de son point d'entrée à sa sortie ou son absorption.

    ``side`` désigne le côté par lequel l'onde aborde la case courante :

    * case vide : elle ressort par le côté opposé ;
    * face plane (côté couvert par la gemme) : demi-tour ;
    * diagonale (abordée par un côté libre) : virage à angle droit.

    Chaque case échange ses côtés deux à deux : le trajet est réversible et se termine.
    """
    try:
        port = PORT_BY_LABEL[entry]
    except KeyError:
        raise ValueError(f"Point d'entrée inconnu : {entry!r}") from None

    occupancy = board.occupancy()
    cell, side = port.cell, port.direction.opposite
    pigments: set[Pigment] = set()
    hits: list[GemKind] = []
    path = [PathPoint(*_edge_midpoint(cell, side), WaveColor.TRANSPARENT)]

    for _ in range(4 * BOARD_WIDTH * BOARD_HEIGHT + 1):
        if not cell.is_inside:
            color = mix_colors(pigments)
            path.append(PathPoint(*_edge_midpoint(cell, side), color))
            result = RayResult(entry, _exit_label(cell), color)
            return RayTrace(result, tuple(path), tuple(hits))

        content = occupancy.get(cell)
        if content is None:
            leaving = side.opposite
        else:
            kind, shape = content
            spec = GEM_SPECS[kind]
            flat = side in shape.solid_sides
            x, y = _edge_midpoint(cell, side) if flat else (cell.col + 0.5, cell.row + 0.5)
            hits.append(kind)
            if spec.absorbs:
                path.append(PathPoint(x, y, mix_colors(pigments)))
                return RayTrace(RayResult(entry, None, None), tuple(path), tuple(hits))
            if spec.pigment is not None:
                pigments.add(spec.pigment)
            path.append(PathPoint(x, y, mix_colors(pigments)))
            leaving = side if flat else _other_open_side(shape, side)

        cell, side = cell.step(leaving), leaving.opposite

    raise RuntimeError("Trajectoire sans fin : plateau incohérent.")


def probe_cell(board: Board, cell: Coord) -> CellAnswer:
    """Répond à « Qu'y a-t-il en … ? » : la couleur, jamais la forme."""
    if not cell.is_inside:
        raise ValueError(f"Case hors du plateau : {cell}")
    content = board.occupancy().get(cell)
    if content is None:
        return CellAnswer(cell, CellContent.EMPTY)
    return CellAnswer(cell, GEM_SPECS[content[0]].content)


# --------------------------------------------------------------------------- Placement


def hidden_gems(pieces: Sequence[Piece]) -> list[GemKind]:
    """Gemmes qu'aucune ligne droite partant d'un bord n'atteint en premier."""
    occupancy = Board(tuple(pieces)).occupancy()
    visible: set[GemKind] = set()
    for port in PORTS:
        cell = port.cell
        while cell.is_inside:
            if cell in occupancy:
                visible.add(occupancy[cell][0])
                break
            cell = cell.step(port.direction)
    return [piece.kind for piece in pieces if piece.kind not in visible]


def _share_a_side(first: Mapping[Coord, CellShape], second: Mapping[Coord, CellShape]) -> bool:
    """Vrai si deux pièces ont un segment de bord commun (le contact par un point est permis)."""
    for cell, shape in first.items():
        for side in shape.solid_sides:
            neighbour = second.get(cell.step(side))
            if neighbour is not None and side.opposite in neighbour.solid_sides:
                return True
    return False


def validate_placement(
    pieces: Sequence[Piece], required: Sequence[GemKind] | None = None
) -> list[PlacementIssue]:
    """Contrôle les règles de placement. ``required`` impose la liste exacte des gemmes.

    L'alignement sur la grille (coins sur les intersections) est garanti par construction.
    """
    issues: list[PlacementIssue] = []

    def report(code: IssueCode, text: str, *kinds: GemKind) -> None:
        names = " et ".join(GEM_SPECS[k].label for k in kinds)
        issues.append(PlacementIssue(code, kinds, f"{names} : {text}"))

    placed = [piece.kind for piece in pieces]
    for kind in dict.fromkeys(placed):
        if placed.count(kind) > 1:
            report(IssueCode.DUPLICATE, "gemme posée en double", kind)
    if required is not None:
        for kind in required:
            if kind not in placed:
                report(IssueCode.MISSING, "gemme non placée", kind)
        for kind in dict.fromkeys(placed):
            if kind not in required:
                report(IssueCode.UNEXPECTED, "ne fait pas partie de cette partie", kind)

    cells = [piece.cells() for piece in pieces]
    geometry_ok = True
    for piece, own in zip(pieces, cells):
        if not all(cell.is_inside for cell in own):
            report(IssueCode.OUT_OF_BOUNDS, "dépasse du plateau", piece.kind)
            geometry_ok = False
    for i, j in combinations(range(len(pieces)), 2):
        kinds = (pieces[i].kind, pieces[j].kind)
        if cells[i].keys() & cells[j].keys():
            report(IssueCode.OVERLAP, "se chevauchent", *kinds)
            geometry_ok = False
        elif _share_a_side(cells[i], cells[j]):
            report(IssueCode.SIDE_CONTACT, "se touchent par un côté", *kinds)

    if geometry_ok:
        for kind in hidden_gems(pieces):
            report(IssueCode.HIDDEN, "gemme entièrement masquée depuis tous les bords", kind)
    return issues


@lru_cache(maxsize=None)
def all_placements(kind: GemKind) -> tuple[Piece, ...]:
    """Toutes les poses distinctes d'une gemme à l'intérieur du plateau."""
    orientations: dict[tuple[tuple[int, int, CellShape], ...], Orientation] = {}
    for mirrored in (False, True) if GEM_SPECS[kind].flippable else (False,):
        for turns in range(4):
            orientation = Orientation(turns, mirrored)
            orientations.setdefault(shape_of(kind, orientation).cells, orientation)
    return tuple(
        Piece(kind, Coord(col, row), orientation)
        for orientation in orientations.values()
        for row in range(BOARD_HEIGHT - shape_of(kind, orientation).height + 1)
        for col in range(BOARD_WIDTH - shape_of(kind, orientation).width + 1)
    )


def _signature(pieces: Iterable[Piece]) -> frozenset[tuple[Coord, CellContent, CellShape]]:
    return frozenset(
        (cell, piece.spec.content, part)
        for piece in pieces
        for cell, part in piece.cells().items()
    )


def _colored_cells(pieces: Iterable[Piece]) -> frozenset[tuple[Coord, CellContent]]:
    """Tout ce que les questions sur les cases peuvent apprendre."""
    return frozenset((cell, content) for cell, content, _ in _signature(pieces))


def _wave_table(pieces: Sequence[Piece]) -> tuple[RayResult, ...]:
    """Les réponses aux 36 ondes possibles."""
    board = Board(tuple(pieces))
    return tuple(trace_ray(board, port.label).result for port in PORTS)


def is_deducible(pieces: Sequence[Piece]) -> bool:
    """Faux si une autre disposition légale répond pareil à toutes les questions possibles.

    Cela arrive rarement, par exemple quand le Corps noir empêche d'atteindre la face qui
    distinguerait les deux sens d'un parallélogramme : aucun joueur ne pourrait trancher.
    """
    colored = _colored_cells(pieces)
    candidates = [
        [
            other
            for other in all_placements(piece.kind)
            if all((cell, piece.spec.content) in colored for cell in other.cells())
        ]
        for piece in pieces
    ]
    signature, waves = _signature(pieces), _wave_table(pieces)
    return not any(
        _signature(rival) != signature
        and _colored_cells(rival) == colored
        and not validate_placement(rival)
        and _wave_table(rival) == waves
        for rival in product(*candidates)
    )


def _pick(rng: random.Random, items: Sequence[T]) -> T:
    # Seul Random.random() est garanti stable d'une version de Python à l'autre.
    return items[int(rng.random() * len(items))]


def generate_board(seed: str | int, options: GameOptions = GameOptions()) -> Board:
    """Tire un plateau secret valide ; même seed et mêmes extensions = même plateau.

    Tirage par rejet : chaque disposition légale et déductible a la même probabilité.
    """
    rng = random.Random(normalize_seed(seed))
    kinds = options.gem_kinds
    for _ in range(100_000):
        pieces = tuple(_pick(rng, all_placements(kind)) for kind in kinds)
        if not validate_placement(pieces, kinds) and is_deducible(pieces):
            return Board(pieces)
    raise RuntimeError("Impossible de générer un plateau valide.")


def check_solution(secret: Board, pieces: Sequence[Piece]) -> bool:
    """Compare ce qui est visible case par case (couleur et forme)."""
    return len(pieces) == len(secret.pieces) and _signature(pieces) == _signature(secret.pieces)


# --------------------------------------------------------------------------- Hypothèses


class Hypothesis:
    """Feuille de solutions du joueur : gemmes supposées et annotations."""

    def __init__(self, kinds: Sequence[GemKind]) -> None:
        self.kinds: tuple[GemKind, ...] = tuple(kinds)
        self._pieces: dict[GemKind, Piece] = {}
        self._orientations: dict[GemKind, Orientation] = {k: Orientation() for k in kinds}
        self._notes: dict[Coord, NoteMark] = {}

    @property
    def pieces(self) -> tuple[Piece, ...]:
        return tuple(self._pieces[k] for k in self.kinds if k in self._pieces)

    def piece(self, kind: GemKind) -> Piece | None:
        return self._pieces.get(kind)

    def orientation(self, kind: GemKind) -> Orientation:
        return self._orientations[kind]

    def unplaced(self) -> tuple[GemKind, ...]:
        return tuple(k for k in self.kinds if k not in self._pieces)

    def piece_at(self, cell: Coord) -> Piece | None:
        return next((p for p in self._pieces.values() if cell in p.cells()), None)

    def _fits(self, piece: Piece) -> bool:
        """Dans le plateau et sans chevauchement (les autres règles sont signalées à part)."""
        cells = piece.cells().keys()
        return all(c.is_inside for c in cells) and not any(
            other.kind is not piece.kind and cells & other.cells().keys()
            for other in self._pieces.values()
        )

    @staticmethod
    def _clamped(kind: GemKind, orientation: Orientation, col: int, row: int) -> Piece:
        shape = shape_of(kind, orientation)
        origin = Coord(
            max(0, min(col, BOARD_WIDTH - shape.width)),
            max(0, min(row, BOARD_HEIGHT - shape.height)),
        )
        return Piece(kind, origin, orientation)

    def preview(self, kind: GemKind, target: Coord) -> tuple[Piece, bool]:
        """Pose envisagée sous le curseur et indication de sa faisabilité.

        La case ``target`` reçoit une partie pleine de la gemme (sauf contre un bord),
        jamais un coin vide de sa boîte englobante.
        """
        orientation = self._orientations[kind]
        shape = shape_of(kind, orientation)
        anchor_x, anchor_y, _ = min(
            shape.cells,
            key=lambda c: (
                abs(c[0] - (shape.width - 1) / 2) + abs(c[1] - (shape.height - 1) / 2),
                c[2] is not CellShape.FULL,
            ),
        )
        piece = self._clamped(kind, orientation, target.col - anchor_x, target.row - anchor_y)
        return piece, self._fits(piece)

    def place(self, piece: Piece) -> bool:
        if piece.kind not in self.kinds or not self._fits(piece):
            return False
        self._pieces[piece.kind] = piece
        self._orientations[piece.kind] = piece.orientation
        return True

    def remove(self, kind: GemKind) -> Piece | None:
        return self._pieces.pop(kind, None)

    def _reorient(self, kind: GemKind, orientation: Orientation) -> bool:
        current = self._pieces.get(kind)
        if current is None:
            self._orientations[kind] = orientation
            return True
        old, new = current.shape, shape_of(kind, orientation)
        moved = self._clamped(
            kind,
            orientation,
            current.origin.col + int((old.width - new.width) / 2),
            current.origin.row + int((old.height - new.height) / 2),
        )
        return self.place(moved)

    def rotate(self, kind: GemKind) -> bool:
        """Quart de tour ; refusé si la gemme posée en chevaucherait une autre."""
        return self._reorient(kind, self._orientations[kind].rotated())

    def flip(self, kind: GemKind) -> bool:
        if not GEM_SPECS[kind].flippable:
            return False
        return self._reorient(kind, self._orientations[kind].flipped())

    def clear(self) -> None:
        self._pieces.clear()
        self._notes.clear()

    def note(self, cell: Coord) -> NoteMark:
        return self._notes.get(cell, NoteMark.NONE)

    def notes(self) -> dict[Coord, NoteMark]:
        return dict(self._notes)

    def cycle_note(self, cell: Coord) -> None:
        mark = self.note(cell).next()
        if mark is NoteMark.NONE:
            self._notes.pop(cell, None)
        else:
            self._notes[cell] = mark

    def clear_note(self, cell: Coord) -> None:
        self._notes.pop(cell, None)

    def issues(self) -> list[PlacementIssue]:
        return validate_placement(self.pieces)


# --------------------------------------------------------------------------- Partie


class GameOverError(RuntimeError):
    """Action de jeu demandée alors que la partie est terminée."""


class SecretError(RuntimeError):
    """Tentative de consulter la solution avant la fin de la partie."""


class GameSession:
    """Une partie en solitaire : le programme tient le rôle du maître du jeu."""

    def __init__(
        self,
        seed: str | int,
        options: GameOptions = GameOptions(),
        clock: Clock = datetime.now,
        board: Board | None = None,
    ) -> None:
        self.seed = normalize_seed(seed)
        self.options = options
        self._board = board if board is not None else generate_board(self.seed, options)
        self.history = History(clock)
        self.hypothesis = Hypothesis(options.gem_kinds)
        self.attempts_left = options.max_attempts
        self.status = GameStatus.PLAYING

    @property
    def game_code(self) -> str:
        return format_game_code(self.seed, self.options)

    @property
    def is_over(self) -> bool:
        return self.status is not GameStatus.PLAYING

    def _require_playing(self) -> None:
        if self.is_over:
            raise GameOverError("La partie est terminée.")

    def fire(self, entry: str) -> tuple[HistoryEntry, bool]:
        """Émet une onde. Retourne l'entrée d'historique et « est-ce un nouveau tour ? ».

        Redemander une réponse connue est gratuit ; comme les ondes sont réversibles,
        cela vaut aussi pour un point de sortie déjà annoncé.
        """
        known = self.history.wave_at_port(entry)
        if known is not None:
            return known, False
        self._require_playing()
        return self.history.add_wave(trace_ray(self._board, entry).result), True

    def probe(self, cell: Coord) -> tuple[HistoryEntry, bool]:
        """Interroge une case (une question déjà posée ne coûte rien)."""
        known = self.history.find_cell(cell)
        if known is not None:
            return known, False
        self._require_playing()
        return self.history.add_cell(probe_cell(self._board, cell)), True

    def submit(self) -> SubmitOutcome:
        """Propose la disposition actuelle de la feuille de solutions."""
        self._require_playing()
        pieces = self.hypothesis.pieces
        issues = validate_placement(pieces, self.options.gem_kinds)
        if issues:
            return SubmitOutcome(False, False, tuple(issues))
        correct = check_solution(self._board, pieces)
        self.history.add_proposal(correct)
        if correct:
            self.status = GameStatus.WON
        else:
            self.attempts_left -= 1
            if self.attempts_left == 0:
                self.status = GameStatus.LOST
        return SubmitOutcome(True, correct)

    def give_up(self) -> None:
        self._require_playing()
        self.status = GameStatus.LOST

    def solution(self) -> Board:
        if not self.is_over:
            raise SecretError("La solution reste cachée tant que la partie continue.")
        return self._board

    def reveal_trace(self, entry: str) -> RayTrace:
        return trace_ray(self.solution(), entry)
