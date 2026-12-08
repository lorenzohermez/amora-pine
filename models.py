"""Structures de données pures d'Amora Pine (aucune règle de partie, aucune dépendance Pygame).

Repère : colonne 0..9 de gauche à droite, ligne 0..7 de haut en bas.

Toutes les gemmes sont des pièces de tangram alignées sur la grille : une case est
soit vide, soit entièrement occupée, soit occupée par un demi-carré (triangle).
Cette représentation entière rend la physique des ondes exacte (aucun flottant).
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum
from functools import lru_cache
from types import MappingProxyType
from typing import Final, Mapping

BOARD_WIDTH: Final = 10
BOARD_HEIGHT: Final = 8
ROW_LABELS: Final = "ABCDEFGH"


class Direction(Enum):
    """Direction (ou côté d'une case) sous forme de vecteur (dx, dy)."""

    NORTH = (0, -1)
    EAST = (1, 0)
    SOUTH = (0, 1)
    WEST = (-1, 0)

    @property
    def dx(self) -> int:
        return int(self.value[0])

    @property
    def dy(self) -> int:
        return int(self.value[1])

    @property
    def opposite(self) -> Direction:
        return Direction((-self.dx, -self.dy))


class CellShape(Enum):
    """Partie d'une case occupée ; un demi-carré est nommé d'après son angle droit."""

    FULL = "■"
    HALF_NW = "◤"
    HALF_NE = "◥"
    HALF_SE = "◢"
    HALF_SW = "◣"

    @property
    def solid_sides(self) -> frozenset[Direction]:
        """Côtés de la case entièrement couverts par la gemme (faces planes)."""
        return _SOLID_SIDES[self]

    def rotated_cw(self) -> CellShape:
        return _ROTATE_CW[self]

    def mirrored(self) -> CellShape:
        return _MIRROR[self]


_SOLID_SIDES: Final[Mapping[CellShape, frozenset[Direction]]] = {
    CellShape.FULL: frozenset(Direction),
    CellShape.HALF_NW: frozenset({Direction.NORTH, Direction.WEST}),
    CellShape.HALF_NE: frozenset({Direction.NORTH, Direction.EAST}),
    CellShape.HALF_SE: frozenset({Direction.SOUTH, Direction.EAST}),
    CellShape.HALF_SW: frozenset({Direction.SOUTH, Direction.WEST}),
}
_ROTATE_CW: Final[Mapping[CellShape, CellShape]] = {
    CellShape.FULL: CellShape.FULL,
    CellShape.HALF_NW: CellShape.HALF_NE,
    CellShape.HALF_NE: CellShape.HALF_SE,
    CellShape.HALF_SE: CellShape.HALF_SW,
    CellShape.HALF_SW: CellShape.HALF_NW,
}
_MIRROR: Final[Mapping[CellShape, CellShape]] = {
    CellShape.FULL: CellShape.FULL,
    CellShape.HALF_NW: CellShape.HALF_NE,
    CellShape.HALF_NE: CellShape.HALF_NW,
    CellShape.HALF_SE: CellShape.HALF_SW,
    CellShape.HALF_SW: CellShape.HALF_SE,
}


class Pigment(Enum):
    """Les quatre couleurs de base capables de teinter une onde."""

    RED = "rouge"
    YELLOW = "jaune"
    BLUE = "bleu"
    WHITE = "blanc"


class WaveColor(Enum):
    """Couleur annoncée à la sortie d'une onde (la valeur est le libellé affiché)."""

    TRANSPARENT = "Transparent"
    RED = "Rouge"
    YELLOW = "Jaune"
    BLUE = "Bleu"
    WHITE = "Blanc"
    PINK = "Rose"
    LIGHT_YELLOW = "Jaune clair"
    LIGHT_BLUE = "Bleu clair"
    ORANGE = "Orange"
    VIOLET = "Violet"
    GREEN = "Vert"
    LIGHT_ORANGE = "Orange clair"
    LIGHT_VIOLET = "Violet clair"
    LIGHT_GREEN = "Vert clair"
    BLACK = "Noir"
    GRAY = "Gris"

    @property
    def label(self) -> str:
        return str(self.value)


class CellContent(Enum):
    """Réponse à la question « Qu'y a-t-il en E4 ? » (la valeur est la phrase annoncée)."""

    EMPTY = "Rien"
    RED = "Une gemme rouge"
    YELLOW = "Une gemme jaune"
    BLUE = "Une gemme bleue"
    WHITE = "Une gemme blanche"
    DIAMOND = "Le diamant (transparent)"
    ABSORBED = "Le signal a été absorbé"

    @property
    def label(self) -> str:
        return str(self.value)


class GemKind(Enum):
    """Les sept pièces du jeu (cinq de base, deux extensions)."""

    BLUE_TRIANGLE = "blue_triangle"
    WHITE_TRIANGLE = "white_triangle"
    RED_PARALLELOGRAM = "red_parallelogram"
    YELLOW_TRIANGLE = "yellow_triangle"
    WHITE_RHOMBUS = "white_rhombus"
    DIAMOND = "diamond"
    BLACK_BODY = "black_body"


@dataclass(frozen=True)
class GemSpec:
    """Définition d'une gemme. ``pattern`` dessine la pièce case par case."""

    label: str
    short_label: str
    pattern: tuple[str, ...]
    content: CellContent
    pigment: Pigment | None = None
    absorbs: bool = False
    # Autorise la pose en miroir. N'a d'effet que sur le parallélogramme (seule pièce
    # chirale). Les schémas du livret ne le montrent que dans un sens : mettre False si
    # votre exemplaire ne permet pas de le retourner (règle a, « lignes visibles »).
    flippable: bool = True


# Seul endroit où sont définies les formes et les couleurs des gemmes.
# « · » = case vide, ■ ◤ ◥ ◢ ◣ = partie occupée.
GEM_SPECS: Final[Mapping[GemKind, GemSpec]] = MappingProxyType(
    {
        GemKind.BLUE_TRIANGLE: GemSpec(
            "Grand triangle bleu", "Triangle bleu",
            ("·◢◣·",
             "◢■■◣"),
            CellContent.BLUE, Pigment.BLUE,
        ),
        GemKind.WHITE_TRIANGLE: GemSpec(
            "Grand triangle blanc", "Triangle blanc",
            ("·◢◣·",
             "◢■■◣"),
            CellContent.WHITE, Pigment.WHITE,
        ),
        GemKind.RED_PARALLELOGRAM: GemSpec(
            "Parallélogramme rouge", "Parallélo rouge",
            ("◢■◤",),
            CellContent.RED, Pigment.RED,
        ),
        GemKind.YELLOW_TRIANGLE: GemSpec(
            "Triangle jaune", "Triangle jaune",
            ("■◤",
             "◤·"),
            CellContent.YELLOW, Pigment.YELLOW,
        ),
        GemKind.WHITE_RHOMBUS: GemSpec(
            "Losange blanc", "Losange blanc",
            ("◢◣",
             "◥◤"),
            CellContent.WHITE, Pigment.WHITE,
        ),
        GemKind.DIAMOND: GemSpec(
            "Diamant", "Diamant",
            ("◢◣",),
            CellContent.DIAMOND,
        ),
        GemKind.BLACK_BODY: GemSpec(
            "Corps noir", "Corps noir",
            ("■■",),
            CellContent.ABSORBED, absorbs=True,
        ),
    }
)

BASE_GEMS: Final[tuple[GemKind, ...]] = (
    GemKind.BLUE_TRIANGLE,
    GemKind.WHITE_TRIANGLE,
    GemKind.RED_PARALLELOGRAM,
    GemKind.YELLOW_TRIANGLE,
    GemKind.WHITE_RHOMBUS,
)


@dataclass(frozen=True)
class Coord:
    """Une case du plateau, notée par exemple « E4 » (ligne E, colonne 4)."""

    col: int
    row: int

    @property
    def is_inside(self) -> bool:
        return 0 <= self.col < BOARD_WIDTH and 0 <= self.row < BOARD_HEIGHT

    def step(self, direction: Direction) -> Coord:
        return Coord(self.col + direction.dx, self.row + direction.dy)

    @property
    def label(self) -> str:
        if not self.is_inside:
            raise ValueError(f"Case hors du plateau : {self}")
        return f"{ROW_LABELS[self.row]}{self.col + 1}"


@dataclass(frozen=True)
class Orientation:
    """Orientation d'une pièce : retournement horizontal puis quarts de tour horaires."""

    quarter_turns: int = 0
    mirrored: bool = False

    def __post_init__(self) -> None:
        object.__setattr__(self, "quarter_turns", self.quarter_turns % 4)

    def rotated(self) -> Orientation:
        return Orientation(self.quarter_turns + 1, self.mirrored)

    def flipped(self) -> Orientation:
        """Retourne la pièce telle qu'elle est affichée (miroir gauche/droite)."""
        return Orientation(-self.quarter_turns, not self.mirrored)


@dataclass(frozen=True)
class Shape:
    """Forme orientée : boîte englobante et cases relatives occupées."""

    width: int
    height: int
    cells: tuple[tuple[int, int, CellShape], ...]


@lru_cache(maxsize=None)
def shape_of(kind: GemKind, orientation: Orientation) -> Shape:
    """Calcule la forme d'une gemme dans une orientation donnée."""
    pattern = GEM_SPECS[kind].pattern
    width, height = len(pattern[0]), len(pattern)
    cells = [
        (x, y, CellShape(char))
        for y, line in enumerate(pattern)
        for x, char in enumerate(line)
        if char != "·"
    ]
    if orientation.mirrored:
        cells = [(width - 1 - x, y, part.mirrored()) for x, y, part in cells]
    for _ in range(orientation.quarter_turns):
        cells = [(height - 1 - y, x, part.rotated_cw()) for x, y, part in cells]
        width, height = height, width
    cells.sort(key=lambda item: (item[1], item[0]))
    return Shape(width, height, tuple(cells))


@dataclass(frozen=True)
class Piece:
    """Une gemme posée ; ``origin`` est le coin haut-gauche de sa boîte englobante."""

    kind: GemKind
    origin: Coord
    orientation: Orientation = Orientation()

    @property
    def spec(self) -> GemSpec:
        return GEM_SPECS[self.kind]

    @property
    def shape(self) -> Shape:
        return shape_of(self.kind, self.orientation)

    def cells(self) -> dict[Coord, CellShape]:
        return {
            Coord(self.origin.col + x, self.origin.row + y): part
            for x, y, part in self.shape.cells
        }


@dataclass(frozen=True)
class Board:
    """Disposition des gemmes sur la grille."""

    pieces: tuple[Piece, ...]

    def occupancy(self) -> dict[Coord, tuple[GemKind, CellShape]]:
        return {
            cell: (piece.kind, part)
            for piece in self.pieces
            for cell, part in piece.cells().items()
        }


class Side(Enum):
    """Bord du plateau."""

    TOP = "haut"
    RIGHT = "droite"
    BOTTOM = "bas"
    LEFT = "gauche"


@dataclass(frozen=True)
class Port:
    """Point d'entrée/sortie : haut 1-10, droite 11-18, gauche A-H, bas I-R."""

    label: str
    side: Side
    index: int  # colonne (haut/bas) ou ligne (gauche/droite)

    @property
    def cell(self) -> Coord:
        """Première case rencontrée par une onde émise depuis ce point."""
        if self.side is Side.TOP:
            return Coord(self.index, 0)
        if self.side is Side.BOTTOM:
            return Coord(self.index, BOARD_HEIGHT - 1)
        if self.side is Side.LEFT:
            return Coord(0, self.index)
        return Coord(BOARD_WIDTH - 1, self.index)

    @property
    def direction(self) -> Direction:
        """Direction de l'onde lorsqu'elle entre sur le plateau."""
        return {
            Side.TOP: Direction.SOUTH,
            Side.BOTTOM: Direction.NORTH,
            Side.LEFT: Direction.EAST,
            Side.RIGHT: Direction.WEST,
        }[self.side]


PORTS: Final[tuple[Port, ...]] = (
    *(Port(str(i + 1), Side.TOP, i) for i in range(BOARD_WIDTH)),
    *(Port(str(BOARD_WIDTH + i + 1), Side.RIGHT, i) for i in range(BOARD_HEIGHT)),
    *(Port(ROW_LABELS[i], Side.LEFT, i) for i in range(BOARD_HEIGHT)),
    *(Port(chr(ord("I") + i), Side.BOTTOM, i) for i in range(BOARD_WIDTH)),
)
PORT_BY_LABEL: Final[Mapping[str, Port]] = MappingProxyType({p.label: p for p in PORTS})


@dataclass(frozen=True)
class RayResult:
    """Ce que le maître du jeu annonce. ``exit`` et ``color`` valent None si absorbée."""

    entry: str
    exit: str | None
    color: WaveColor | None

    @property
    def absorbed(self) -> bool:
        return self.exit is None


@dataclass(frozen=True)
class PathPoint:
    """Sommet d'une trajectoire, en unités de case ; ``color`` = teinte après ce point."""

    x: float
    y: float
    color: WaveColor


@dataclass(frozen=True)
class RayTrace:
    """Trajectoire complète d'une onde (information secrète pendant la partie)."""

    result: RayResult
    path: tuple[PathPoint, ...]
    hits: tuple[GemKind, ...]


@dataclass(frozen=True)
class CellAnswer:
    """Réponse à l'interrogation d'une case."""

    cell: Coord
    content: CellContent


@dataclass(frozen=True)
class GameOptions:
    """Extensions et nombre de propositions autorisées (1 en duel, 2 avec maître du jeu)."""

    diamond: bool = False
    black_body: bool = False
    max_attempts: int = 2

    def __post_init__(self) -> None:
        if self.max_attempts < 1:
            raise ValueError("Il faut au moins une tentative.")

    @property
    def gem_kinds(self) -> tuple[GemKind, ...]:
        extras: list[GemKind] = []
        if self.diamond:
            extras.append(GemKind.DIAMOND)
        if self.black_body:
            extras.append(GemKind.BLACK_BODY)
        return BASE_GEMS + tuple(extras)


class GameStatus(Enum):
    PLAYING = "en cours"
    WON = "gagnée"
    LOST = "perdue"


class IssueCode(Enum):
    MISSING = "missing"
    DUPLICATE = "duplicate"
    UNEXPECTED = "unexpected"
    OUT_OF_BOUNDS = "out_of_bounds"
    OVERLAP = "overlap"
    SIDE_CONTACT = "side_contact"
    HIDDEN = "hidden"


@dataclass(frozen=True)
class PlacementIssue:
    """Une règle de placement non respectée."""

    code: IssueCode
    kinds: tuple[GemKind, ...]
    message: str


@dataclass(frozen=True)
class SubmitOutcome:
    """``accepted`` est faux si la proposition est irrégulière (elle ne coûte alors rien)."""

    accepted: bool
    correct: bool
    issues: tuple[PlacementIssue, ...] = ()


class NoteMark(Enum):
    """Annotation personnelle du joueur sur une case."""

    NONE = 0
    EMPTY = 1
    MAYBE = 2
    RED = 3
    YELLOW = 4
    BLUE = 5
    WHITE = 6

    def next(self) -> NoteMark:
        return NoteMark((self.value + 1) % len(NoteMark))
