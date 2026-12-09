/**
 * Structures de données pures d'Amora Pine (aucune règle de partie, aucune dépendance React).
 *
 * Repère : colonne 0..9 de gauche à droite, ligne 0..7 de haut en bas.
 *
 * Toutes les gemmes sont des pièces de tangram alignées sur la grille : une case est
 * soit vide, soit entièrement occupée, soit occupée par un demi-carré (triangle).
 * Cette représentation entière rend la physique des ondes exacte (aucun flottant).
 *
 * Le code reste dans le sous-ensemble « effaçable » de TypeScript (pas d'`enum`, pas de
 * propriétés de paramètre) : Node sait l'exécuter tel quel pour les tests.
 */

export const BOARD_WIDTH = 10;
export const BOARD_HEIGHT = 8;
export const ROW_LABELS = "ABCDEFGH";

// ------------------------------------------------------------------ Directions

/** Direction (ou côté d'une case). L'ordre N, E, S, O est celui de la version Python. */
export type Direction = "N" | "E" | "S" | "W";
export const DIRECTIONS: readonly Direction[] = ["N", "E", "S", "W"];

const VECTORS: Readonly<Record<Direction, readonly [number, number]>> = {
  N: [0, -1],
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
};
const OPPOSITES: Readonly<Record<Direction, Direction>> = { N: "S", E: "W", S: "N", W: "E" };

export const dx = (direction: Direction): number => VECTORS[direction][0];
export const dy = (direction: Direction): number => VECTORS[direction][1];
export const opposite = (direction: Direction): Direction => OPPOSITES[direction];

// ------------------------------------------------------------------ Formes de case

/** Partie d'une case occupée ; un demi-carré est nommé d'après son angle droit. */
export type CellShape = "FULL" | "NW" | "NE" | "SE" | "SW";
export const CELL_SHAPES: readonly CellShape[] = ["FULL", "NW", "NE", "SE", "SW"];

/** Caractères des motifs de `GEM_SPECS` (« · » = case vide). */
const GLYPHS: Readonly<Record<string, CellShape>> = {
  "■": "FULL",
  "◤": "NW",
  "◥": "NE",
  "◢": "SE",
  "◣": "SW",
};

const SOLID_SIDES: Readonly<Record<CellShape, readonly Direction[]>> = {
  FULL: ["N", "E", "S", "W"],
  NW: ["N", "W"],
  NE: ["N", "E"],
  SE: ["S", "E"],
  SW: ["S", "W"],
};
const ROTATED_CW: Readonly<Record<CellShape, CellShape>> = {
  FULL: "FULL",
  NW: "NE",
  NE: "SE",
  SE: "SW",
  SW: "NW",
};
const MIRRORED: Readonly<Record<CellShape, CellShape>> = {
  FULL: "FULL",
  NW: "NE",
  NE: "NW",
  SE: "SW",
  SW: "SE",
};

/** Côtés de la case entièrement couverts par la gemme (faces planes). */
export const solidSides = (shape: CellShape): readonly Direction[] => SOLID_SIDES[shape];
export const hasSolidSide = (shape: CellShape, side: Direction): boolean =>
  SOLID_SIDES[shape].includes(side);
export const rotatedCw = (shape: CellShape): CellShape => ROTATED_CW[shape];
export const mirroredShape = (shape: CellShape): CellShape => MIRRORED[shape];

// ------------------------------------------------------------------ Couleurs

/** Les quatre couleurs de base capables de teinter une onde. */
export type Pigment = "RED" | "YELLOW" | "BLUE" | "WHITE";
export const PIGMENTS: readonly Pigment[] = ["RED", "YELLOW", "BLUE", "WHITE"];

/** Couleur annoncée à la sortie d'une onde. */
export type WaveColor =
  | "TRANSPARENT"
  | "RED"
  | "YELLOW"
  | "BLUE"
  | "WHITE"
  | "PINK"
  | "LIGHT_YELLOW"
  | "LIGHT_BLUE"
  | "ORANGE"
  | "VIOLET"
  | "GREEN"
  | "LIGHT_ORANGE"
  | "LIGHT_VIOLET"
  | "LIGHT_GREEN"
  | "BLACK"
  | "GRAY";

export const WAVE_COLORS: readonly WaveColor[] = [
  "TRANSPARENT",
  "RED",
  "YELLOW",
  "BLUE",
  "WHITE",
  "PINK",
  "LIGHT_YELLOW",
  "LIGHT_BLUE",
  "ORANGE",
  "VIOLET",
  "GREEN",
  "LIGHT_ORANGE",
  "LIGHT_VIOLET",
  "LIGHT_GREEN",
  "BLACK",
  "GRAY",
];

export const WAVE_LABELS: Readonly<Record<WaveColor, string>> = {
  TRANSPARENT: "Transparent",
  RED: "Rouge",
  YELLOW: "Jaune",
  BLUE: "Bleu",
  WHITE: "Blanc",
  PINK: "Rose",
  LIGHT_YELLOW: "Jaune clair",
  LIGHT_BLUE: "Bleu clair",
  ORANGE: "Orange",
  VIOLET: "Violet",
  GREEN: "Vert",
  LIGHT_ORANGE: "Orange clair",
  LIGHT_VIOLET: "Violet clair",
  LIGHT_GREEN: "Vert clair",
  BLACK: "Noir",
  GRAY: "Gris",
};

/** Réponse à la question « Qu'y a-t-il en E4 ? ». */
export type CellContent =
  | "EMPTY"
  | "RED"
  | "YELLOW"
  | "BLUE"
  | "WHITE"
  | "DIAMOND"
  | "ABSORBED";
export const CELL_CONTENTS: readonly CellContent[] = [
  "EMPTY",
  "RED",
  "YELLOW",
  "BLUE",
  "WHITE",
  "DIAMOND",
  "ABSORBED",
];
export const CONTENT_LABELS: Readonly<Record<CellContent, string>> = {
  EMPTY: "Rien",
  RED: "Une gemme rouge",
  YELLOW: "Une gemme jaune",
  BLUE: "Une gemme bleue",
  WHITE: "Une gemme blanche",
  DIAMOND: "Le diamant (transparent)",
  ABSORBED: "Le signal a été absorbé",
};

// ------------------------------------------------------------------ Gemmes

/** Les sept pièces du jeu (cinq de base, deux extensions). */
export type GemKind =
  | "blue_triangle"
  | "white_triangle"
  | "red_parallelogram"
  | "yellow_triangle"
  | "white_rhombus"
  | "diamond"
  | "black_body";

export const ALL_GEM_KINDS: readonly GemKind[] = [
  "blue_triangle",
  "white_triangle",
  "red_parallelogram",
  "yellow_triangle",
  "white_rhombus",
  "diamond",
  "black_body",
];

/** Définition d'une gemme. `pattern` dessine la pièce case par case. */
export interface GemSpec {
  readonly label: string;
  readonly shortLabel: string;
  readonly pattern: readonly string[];
  readonly content: CellContent;
  readonly pigment: Pigment | null;
  readonly absorbs: boolean;
  /**
   * Autorise la pose en miroir. N'a d'effet que sur le parallélogramme (seule pièce
   * chirale). Les schémas du livret ne le montrent que dans un sens : mettre `false` si
   * votre exemplaire ne permet pas de le retourner (règle a, « lignes visibles »).
   */
  readonly flippable: boolean;
}

const spec = (
  label: string,
  shortLabel: string,
  pattern: readonly string[],
  content: CellContent,
  pigment: Pigment | null = null,
  absorbs = false,
): GemSpec => ({ label, shortLabel, pattern, content, pigment, absorbs, flippable: true });

/**
 * Seul endroit où sont définies les formes et les couleurs des gemmes.
 * « · » = case vide, ■ ◤ ◥ ◢ ◣ = partie occupée.
 * Modifier ce tableau change les mines produites par les seeds.
 */
export const GEM_SPECS: Readonly<Record<GemKind, GemSpec>> = {
  blue_triangle: spec("Grand triangle bleu", "Triangle bleu", ["·◢◣·", "◢■■◣"], "BLUE", "BLUE"),
  white_triangle: spec(
    "Grand triangle blanc",
    "Triangle blanc",
    ["·◢◣·", "◢■■◣"],
    "WHITE",
    "WHITE",
  ),
  red_parallelogram: spec("Parallélogramme rouge", "Parallélo rouge", ["◢■◤"], "RED", "RED"),
  yellow_triangle: spec("Triangle jaune", "Triangle jaune", ["■◤", "◤·"], "YELLOW", "YELLOW"),
  white_rhombus: spec("Losange blanc", "Losange blanc", ["◢◣", "◥◤"], "WHITE", "WHITE"),
  diamond: spec("Diamant", "Diamant", ["◢◣"], "DIAMOND"),
  black_body: spec("Corps noir", "Corps noir", ["■■"], "ABSORBED", null, true),
};

export const BASE_GEMS: readonly GemKind[] = [
  "blue_triangle",
  "white_triangle",
  "red_parallelogram",
  "yellow_triangle",
  "white_rhombus",
];

// ------------------------------------------------------------------ Coordonnées

/** Une case du plateau, notée par exemple « E4 » (ligne E, colonne 4). */
export interface Coord {
  readonly col: number;
  readonly row: number;
}

export const coord = (col: number, row: number): Coord => ({ col, row });
export const isInside = (cell: Coord): boolean =>
  cell.col >= 0 && cell.col < BOARD_WIDTH && cell.row >= 0 && cell.row < BOARD_HEIGHT;
export const stepCoord = (cell: Coord, direction: Direction): Coord => ({
  col: cell.col + dx(direction),
  row: cell.row + dy(direction),
});
export const sameCoord = (a: Coord, b: Coord): boolean => a.col === b.col && a.row === b.row;

/** Clé numérique unique d'une case, y compris légèrement hors du plateau. */
export const cellKey = (col: number, row: number): number =>
  (row + 1000) * 4000 + (col + 1000);
export const keyOf = (cell: Coord): number => cellKey(cell.col, cell.row);

export const coordLabel = (cell: Coord): string => {
  if (!isInside(cell)) {
    throw new RangeError(`Case hors du plateau : (${cell.col}, ${cell.row})`);
  }
  return `${ROW_LABELS[cell.row]}${cell.col + 1}`;
};

// ------------------------------------------------------------------ Orientations et pièces

/** Orientation d'une pièce : retournement horizontal puis quarts de tour horaires. */
export interface Orientation {
  readonly quarterTurns: number;
  readonly mirrored: boolean;
}

export const orientation = (quarterTurns = 0, mirrored = false): Orientation => ({
  quarterTurns: ((quarterTurns % 4) + 4) % 4,
  mirrored,
});
export const NO_ROTATION: Orientation = orientation();
export const rotated = (o: Orientation): Orientation => orientation(o.quarterTurns + 1, o.mirrored);
/** Retourne la pièce telle qu'elle est affichée (miroir gauche/droite). */
export const flipped = (o: Orientation): Orientation => orientation(-o.quarterTurns, !o.mirrored);
export const sameOrientation = (a: Orientation, b: Orientation): boolean =>
  a.quarterTurns === b.quarterTurns && a.mirrored === b.mirrored;

export interface ShapeCell {
  readonly x: number;
  readonly y: number;
  readonly part: CellShape;
}

/** Forme orientée : boîte englobante et cases relatives occupées (triées ligne puis colonne). */
export interface Shape {
  readonly width: number;
  readonly height: number;
  readonly cells: readonly ShapeCell[];
}

const shapeCache = new Map<string, Shape>();

/** Calcule la forme d'une gemme dans une orientation donnée. */
export function shapeOf(kind: GemKind, o: Orientation): Shape {
  const cacheKey = `${kind}/${o.quarterTurns}/${o.mirrored}`;
  const cached = shapeCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const pattern = GEM_SPECS[kind].pattern;
  let width = pattern[0]!.length;
  let height = pattern.length;
  let cells: ShapeCell[] = [];
  pattern.forEach((line, y) => {
    [...line].forEach((char, x) => {
      const part = GLYPHS[char];
      if (part !== undefined) cells.push({ x, y, part });
    });
  });
  if (o.mirrored) {
    cells = cells.map(({ x, y, part }) => ({ x: width - 1 - x, y, part: mirroredShape(part) }));
  }
  for (let turn = 0; turn < o.quarterTurns; turn += 1) {
    cells = cells.map(({ x, y, part }) => ({ x: height - 1 - y, y: x, part: rotatedCw(part) }));
    [width, height] = [height, width];
  }
  cells.sort((a, b) => a.y - b.y || a.x - b.x);
  const shape: Shape = { width, height, cells };
  shapeCache.set(cacheKey, shape);
  return shape;
}

/** Une gemme posée ; `origin` est le coin haut-gauche de sa boîte englobante. */
export interface Piece {
  readonly kind: GemKind;
  readonly origin: Coord;
  readonly orientation: Orientation;
}

export const piece = (
  kind: GemKind,
  col: number,
  row: number,
  quarterTurns = 0,
  mirrored = false,
): Piece => ({ kind, origin: coord(col, row), orientation: orientation(quarterTurns, mirrored) });

export const pieceShape = (p: Piece): Shape => shapeOf(p.kind, p.orientation);

/** Cases occupées par la pièce, indexées par `keyOf`. */
export function pieceCells(p: Piece): Map<number, CellShape> {
  const cells = new Map<number, CellShape>();
  for (const { x, y, part } of pieceShape(p).cells) {
    cells.set(cellKey(p.origin.col + x, p.origin.row + y), part);
  }
  return cells;
}

/** Liste des cases occupées sous forme de coordonnées. */
export function pieceCoords(p: Piece): Coord[] {
  return pieceShape(p).cells.map(({ x, y }) => coord(p.origin.col + x, p.origin.row + y));
}

export const samePiece = (a: Piece, b: Piece): boolean =>
  a.kind === b.kind && sameCoord(a.origin, b.origin) && sameOrientation(a.orientation, b.orientation);

/** Disposition des gemmes sur la grille. */
export interface Board {
  readonly pieces: readonly Piece[];
}

export interface Occupant {
  readonly kind: GemKind;
  readonly part: CellShape;
}

/** Contenu de chaque case occupée (en cas de chevauchement, la dernière pièce l'emporte). */
export function occupancy(board: Board): Map<number, Occupant> {
  const result = new Map<number, Occupant>();
  for (const p of board.pieces) {
    for (const [key, part] of pieceCells(p)) result.set(key, { kind: p.kind, part });
  }
  return result;
}

// ------------------------------------------------------------------ Points du bord

export type Side = "TOP" | "RIGHT" | "BOTTOM" | "LEFT";

/** Point d'entrée/sortie : haut 1-10, droite 11-18, gauche A-H, bas I-R. */
export interface Port {
  readonly label: string;
  readonly side: Side;
  /** Colonne (haut/bas) ou ligne (gauche/droite). */
  readonly index: number;
}

/** Première case rencontrée par une onde émise depuis ce point. */
export function portCell(port: Port): Coord {
  switch (port.side) {
    case "TOP":
      return coord(port.index, 0);
    case "BOTTOM":
      return coord(port.index, BOARD_HEIGHT - 1);
    case "LEFT":
      return coord(0, port.index);
    default:
      return coord(BOARD_WIDTH - 1, port.index);
  }
}

/** Direction de l'onde lorsqu'elle entre sur le plateau. */
export function portDirection(port: Port): Direction {
  switch (port.side) {
    case "TOP":
      return "S";
    case "BOTTOM":
      return "N";
    case "LEFT":
      return "E";
    default:
      return "W";
  }
}

const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i);

export const PORTS: readonly Port[] = [
  ...range(BOARD_WIDTH).map((i): Port => ({ label: String(i + 1), side: "TOP", index: i })),
  ...range(BOARD_HEIGHT).map(
    (i): Port => ({ label: String(BOARD_WIDTH + i + 1), side: "RIGHT", index: i }),
  ),
  ...range(BOARD_HEIGHT).map((i): Port => ({ label: ROW_LABELS[i]!, side: "LEFT", index: i })),
  ...range(BOARD_WIDTH).map(
    (i): Port => ({ label: String.fromCharCode("I".charCodeAt(0) + i), side: "BOTTOM", index: i }),
  ),
];
export const PORT_BY_LABEL: ReadonlyMap<string, Port> = new Map(PORTS.map((p) => [p.label, p]));

// ------------------------------------------------------------------ Résultats

/** Ce que le maître du jeu annonce. `exit` et `color` valent `null` si l'onde est absorbée. */
export interface RayResult {
  readonly entry: string;
  readonly exit: string | null;
  readonly color: WaveColor | null;
}
export const isAbsorbed = (result: RayResult): boolean => result.exit === null;

/** Sommet d'une trajectoire, en unités de case ; `color` = teinte après ce point. */
export interface PathPoint {
  readonly x: number;
  readonly y: number;
  readonly color: WaveColor;
}

/** Trajectoire complète d'une onde (information secrète pendant la partie). */
export interface RayTrace {
  readonly result: RayResult;
  readonly path: readonly PathPoint[];
  readonly hits: readonly GemKind[];
}

/** Réponse à l'interrogation d'une case. */
export interface CellAnswer {
  readonly cell: Coord;
  readonly content: CellContent;
}

// ------------------------------------------------------------------ Options et issues

/** Extensions et nombre de propositions autorisées (1 en duel, 2 avec maître du jeu). */
export interface GameOptions {
  readonly diamond: boolean;
  readonly blackBody: boolean;
  readonly maxAttempts: number;
}

export function gameOptions(partial: Partial<GameOptions> = {}): GameOptions {
  const options: GameOptions = { diamond: false, blackBody: false, maxAttempts: 2, ...partial };
  if (!Number.isInteger(options.maxAttempts) || options.maxAttempts < 1) {
    throw new RangeError("Il faut au moins une tentative.");
  }
  return options;
}
export const DEFAULT_OPTIONS: GameOptions = gameOptions();

export function gemKinds(options: GameOptions): readonly GemKind[] {
  const extras: GemKind[] = [];
  if (options.diamond) extras.push("diamond");
  if (options.blackBody) extras.push("black_body");
  return [...BASE_GEMS, ...extras];
}

export const sameOptions = (a: GameOptions, b: GameOptions): boolean =>
  a.diamond === b.diamond && a.blackBody === b.blackBody && a.maxAttempts === b.maxAttempts;

export type GameStatus = "PLAYING" | "WON" | "LOST";

export type IssueCode =
  | "missing"
  | "duplicate"
  | "unexpected"
  | "out_of_bounds"
  | "overlap"
  | "side_contact"
  | "hidden";

/** Une règle de placement non respectée. */
export interface PlacementIssue {
  readonly code: IssueCode;
  readonly kinds: readonly GemKind[];
  readonly message: string;
}

/** `accepted` est faux si la proposition est irrégulière (elle ne coûte alors rien). */
export interface SubmitOutcome {
  readonly accepted: boolean;
  readonly correct: boolean;
  readonly issues: readonly PlacementIssue[];
}

/** Annotation personnelle du joueur sur une case. */
export type NoteMark = "NONE" | "EMPTY" | "MAYBE" | "RED" | "YELLOW" | "BLUE" | "WHITE";
export const NOTE_MARKS: readonly NoteMark[] = [
  "NONE",
  "EMPTY",
  "MAYBE",
  "RED",
  "YELLOW",
  "BLUE",
  "WHITE",
];
export const nextNote = (mark: NoteMark): NoteMark =>
  NOTE_MARKS[(NOTE_MARKS.indexOf(mark) + 1) % NOTE_MARKS.length]!;
