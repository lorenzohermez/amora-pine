/** Moteur de règles d'Amora Pine : déterministe et totalement indépendant de React. */

import type { Clock, HistoryEntry } from "./history.ts";
import { History } from "./history.ts";
import type {
  Board,
  CellAnswer,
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
  PlacementIssue,
  Pigment,
  RayTrace,
  SubmitOutcome,
  WaveColor,
} from "./models.ts";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  CELL_CONTENTS,
  CELL_SHAPES,
  DEFAULT_OPTIONS,
  DIRECTIONS,
  GEM_SPECS,
  PIGMENTS,
  PORTS,
  PORT_BY_LABEL,
  WAVE_LABELS,
  coord,
  dx,
  dy,
  flipped,
  gameOptions,
  gemKinds,
  hasSolidSide,
  isInside,
  keyOf,
  NO_ROTATION,
  nextNote,
  occupancy,
  opposite,
  orientation,
  pieceCells,
  pieceCoords,
  pieceShape,
  portCell,
  portDirection,
  rotated,
  shapeOf,
  solidSides,
  stepCoord,
} from "./models.ts";
import { PythonRandom } from "./prng.ts";

// ------------------------------------------------------------------ Couleurs

const PIGMENT_BIT: Readonly<Record<Pigment, number>> = { RED: 1, YELLOW: 2, BLUE: 4, WHITE: 8 };

/** Couleur de l'onde selon les pigments touchés (masque de bits : rouge, jaune, bleu, blanc). */
const COLOR_MIX: readonly WaveColor[] = [
  "TRANSPARENT", // aucun
  "RED", // R
  "YELLOW", // J
  "ORANGE", // R J
  "BLUE", // B
  "VIOLET", // R B
  "GREEN", // J B
  "BLACK", // R J B
  "WHITE", // W
  "PINK", // R W
  "LIGHT_YELLOW", // J W
  "LIGHT_ORANGE", // R J W
  "LIGHT_BLUE", // B W
  "LIGHT_VIOLET", // R B W
  "LIGHT_GREEN", // J B W
  "GRAY", // R J B W
];

/** Chaque couleur ne compte qu'une fois, quel que soit l'ordre des contacts. */
export function mixColors(pigments: Iterable<Pigment>): WaveColor {
  let mask = 0;
  for (const pigment of pigments) mask |= PIGMENT_BIT[pigment];
  return COLOR_MIX[mask]!;
}

/** Table du mélange des couleurs (pour l'aide), des combinaisons les plus simples aux plus riches. */
export function colorMixTable(): { pigments: Pigment[]; result: WaveColor }[] {
  const rows = COLOR_MIX.map((result, mask) => ({
    pigments: PIGMENTS.filter((p) => (mask & PIGMENT_BIT[p]) !== 0),
    result,
  })).filter((row) => row.pigments.length > 0);
  const rank = (row: { pigments: Pigment[] }): number[] =>
    row.pigments.map((p) => PIGMENTS.indexOf(p));
  return rows.sort((a, b) => {
    if (a.pigments.length !== b.pigments.length) return a.pigments.length - b.pigments.length;
    const [ra, rb] = [rank(a), rank(b)];
    for (let i = 0; i < ra.length; i += 1) if (ra[i] !== rb[i]) return ra[i]! - rb[i]!;
    return 0;
  });
}

// ------------------------------------------------------------------ Seeds

/** Sans 0/O ni 1/I/L, faciles à confondre. */
export const SEED_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const MAX_SEED_LENGTH = 32;
const CODE_PATTERN = /^(.*?)(?:#([DN]+))?$/s;
// Python considère comme non imprimables les catégories Unicode C (contrôles, invisibles) et
// Z (séparateurs), sauf l'espace ordinaire.
const NON_PRINTABLE = /[\p{C}\p{Z}]/u;

/** Seed de `length` caractères tirés au hasard (sans biais) avec le générateur du navigateur. */
export function randomSeed(length = 6): string {
  const limit = 256 - (256 % SEED_ALPHABET.length);
  let seed = "";
  while (seed.length < length) {
    for (const byte of globalThis.crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit && seed.length < length) seed += SEED_ALPHABET[byte % SEED_ALPHABET.length];
    }
  }
  return seed;
}

/**
 * Forme canonique, pour qu'une seed recopiée donne toujours la même mine.
 *
 * Ignore les espaces autour, les caractères invisibles (marque d'ordre des octets d'un
 * presse-papiers, par exemple), la casse et la façon d'encoder les accents.
 */
export function normalizeSeed(seed: string | number): string {
  const visible = [...String(seed)].filter((c) => c === " " || !NON_PRINTABLE.test(c)).join("");
  const text = visible.normalize("NFC").trim().toUpperCase();
  if (text === "") throw new RangeError("La seed ne peut pas être vide.");
  return text;
}

/** Code à partager : la seed, suivie des extensions (« #D », « #N » ou « #DN »). */
export function formatGameCode(seed: string | number, options: GameOptions): string {
  const flags = (options.diamond ? "D" : "") + (options.blackBody ? "N" : "");
  return normalizeSeed(seed) + (flags ? `#${flags}` : "");
}

/** Lit un code de partie. Sans suffixe, les options `defaults` sont conservées. */
export function parseGameCode(
  code: string,
  defaults: GameOptions = DEFAULT_OPTIONS,
): { seed: string; options: GameOptions } {
  const match = CODE_PATTERN.exec(normalizeSeed(code));
  const seed = normalizeSeed(match![1]!);
  const flags = match![2];
  if (flags === undefined) return { seed, options: defaults };
  return {
    seed,
    options: gameOptions({
      ...defaults,
      diamond: flags.includes("D"),
      blackBody: flags.includes("N"),
    }),
  };
}

// ------------------------------------------------------------------ Ondes

const edgeMidpoint = (cell: Coord, side: Direction): [number, number] => [
  cell.col + 0.5 + dx(side) * 0.5,
  cell.row + 0.5 + dy(side) * 0.5,
];

/** Point de sortie correspondant à la case située juste hors du plateau. */
function exitLabel(outside: Coord): string {
  if (outside.row < 0) return String(outside.col + 1);
  if (outside.row >= BOARD_HEIGHT) return String.fromCharCode("I".charCodeAt(0) + outside.col);
  if (outside.col < 0) return String.fromCharCode("A".charCodeAt(0) + outside.row);
  return String(BOARD_WIDTH + outside.row + 1);
}

/** Sur un demi-carré, la diagonale renvoie vers l'autre côté libre (virage à 90°). */
function otherOpenSide(shape: CellShape, side: Direction): Direction {
  const found = DIRECTIONS.find((d) => !hasSolidSide(shape, d) && d !== side);
  if (found === undefined) throw new Error("Demi-carré incohérent.");
  return found;
}

/**
 * Suit une onde case par case, de son point d'entrée à sa sortie ou son absorption.
 *
 * `side` désigne le côté par lequel l'onde aborde la case courante :
 *
 * - case vide : elle ressort par le côté opposé ;
 * - face plane (côté couvert par la gemme) : demi-tour ;
 * - diagonale (abordée par un côté libre) : virage à angle droit.
 *
 * Chaque case échange ses côtés deux à deux : le trajet est réversible et se termine.
 */
export function traceRay(board: Board, entry: string): RayTrace {
  const port = PORT_BY_LABEL.get(entry);
  if (port === undefined) throw new RangeError(`Point d'entrée inconnu : ${JSON.stringify(entry)}`);

  const grid = occupancy(board);
  let cell = portCell(port);
  let side = opposite(portDirection(port));
  const pigments = new Set<Pigment>();
  const hits: GemKind[] = [];
  const [startX, startY] = edgeMidpoint(cell, side);
  const path: PathPoint[] = [{ x: startX, y: startY, color: "TRANSPARENT" }];

  for (let step = 0; step < 4 * BOARD_WIDTH * BOARD_HEIGHT + 1; step += 1) {
    if (!isInside(cell)) {
      const color = mixColors(pigments);
      const [x, y] = edgeMidpoint(cell, side);
      path.push({ x, y, color });
      return { result: { entry, exit: exitLabel(cell), color }, path, hits };
    }

    const content = grid.get(keyOf(cell));
    let leaving: Direction;
    if (content === undefined) {
      leaving = opposite(side);
    } else {
      const { kind, part } = content;
      const gem = GEM_SPECS[kind];
      const flat = hasSolidSide(part, side);
      const [x, y] = flat ? edgeMidpoint(cell, side) : [cell.col + 0.5, cell.row + 0.5];
      hits.push(kind);
      if (gem.absorbs) {
        path.push({ x, y, color: mixColors(pigments) });
        return { result: { entry, exit: null, color: null }, path, hits };
      }
      if (gem.pigment !== null) pigments.add(gem.pigment);
      path.push({ x, y, color: mixColors(pigments) });
      leaving = flat ? side : otherOpenSide(part, side);
    }
    cell = stepCoord(cell, leaving);
    side = opposite(leaving);
  }
  throw new Error("Trajectoire sans fin : plateau incohérent.");
}

/** Répond à « Qu'y a-t-il en … ? » : la couleur, jamais la forme. */
export function probeCell(board: Board, cell: Coord): CellAnswer {
  if (!isInside(cell)) throw new RangeError(`Case hors du plateau : (${cell.col}, ${cell.row})`);
  const content = occupancy(board).get(keyOf(cell));
  return { cell, content: content === undefined ? "EMPTY" : GEM_SPECS[content.kind].content };
}

// ------------------------------------------------------------------ Placement

/** Gemmes qu'aucune ligne droite partant d'un bord n'atteint en premier. */
export function hiddenGems(pieces: readonly Piece[]): GemKind[] {
  const grid = occupancy({ pieces });
  const visible = new Set<GemKind>();
  for (const port of PORTS) {
    let cell = portCell(port);
    const direction = portDirection(port);
    while (isInside(cell)) {
      const content = grid.get(keyOf(cell));
      if (content !== undefined) {
        visible.add(content.kind);
        break;
      }
      cell = stepCoord(cell, direction);
    }
  }
  return pieces.filter((p) => !visible.has(p.kind)).map((p) => p.kind);
}

const KEY_STRIDE = 4000;
const keyCol = (key: number): number => (key % KEY_STRIDE) - 1000;
const keyRow = (key: number): number => Math.floor(key / KEY_STRIDE) - 1000;

/** Vrai si deux pièces ont un segment de bord commun (le contact par un point est permis). */
function shareASide(first: Map<number, CellShape>, second: Map<number, CellShape>): boolean {
  for (const [key, shape] of first) {
    const here = coord(keyCol(key), keyRow(key));
    for (const side of solidSides(shape)) {
      const neighbour = second.get(keyOf(stepCoord(here, side)));
      if (neighbour !== undefined && hasSolidSide(neighbour, opposite(side))) return true;
    }
  }
  return false;
}

/**
 * Contrôle les règles de placement. `required` impose la liste exacte des gemmes.
 *
 * L'alignement sur la grille (coins sur les intersections) est garanti par construction.
 */
export function validatePlacement(
  pieces: readonly Piece[],
  required: readonly GemKind[] | null = null,
): PlacementIssue[] {
  const issues: PlacementIssue[] = [];
  const report = (code: IssueCode, text: string, ...kinds: GemKind[]): void => {
    const names = kinds.map((k) => GEM_SPECS[k].label).join(" et ");
    issues.push({ code, kinds, message: `${names} : ${text}` });
  };

  const placed = pieces.map((p) => p.kind);
  const unique = [...new Set(placed)];
  for (const kind of unique) {
    if (placed.filter((k) => k === kind).length > 1) report("duplicate", "gemme posée en double", kind);
  }
  if (required !== null) {
    for (const kind of required) {
      if (!placed.includes(kind)) report("missing", "gemme non placée", kind);
    }
    for (const kind of unique) {
      if (!required.includes(kind)) report("unexpected", "ne fait pas partie de cette partie", kind);
    }
  }

  const cells = pieces.map(pieceCells);
  let geometryOk = true;
  for (const p of pieces) {
    if (!pieceCoords(p).every(isInside)) {
      report("out_of_bounds", "dépasse du plateau", p.kind);
      geometryOk = false;
    }
  }
  for (let i = 0; i < pieces.length; i += 1) {
    for (let j = i + 1; j < pieces.length; j += 1) {
      const kinds: [GemKind, GemKind] = [pieces[i]!.kind, pieces[j]!.kind];
      const [a, b] = [cells[i]!, cells[j]!];
      if ([...a.keys()].some((key) => b.has(key))) {
        report("overlap", "se chevauchent", ...kinds);
        geometryOk = false;
      } else if (shareASide(a, b)) {
        report("side_contact", "se touchent par un côté", ...kinds);
      }
    }
  }

  if (geometryOk) {
    for (const kind of hiddenGems(pieces)) {
      report("hidden", "gemme entièrement masquée depuis tous les bords", kind);
    }
  }
  return issues;
}

const placementCache = new Map<GemKind, readonly Piece[]>();

/** Vide le cache des poses (utile aux tests qui modifient `GEM_SPECS`). */
export function resetPlacementCache(): void {
  placementCache.clear();
}

/** Toutes les poses distinctes d'une gemme à l'intérieur du plateau (ordre stable : voir seeds). */
export function allPlacements(kind: GemKind): readonly Piece[] {
  const cached = placementCache.get(kind);
  if (cached !== undefined) return cached;

  const distinct = new Map<string, Orientation>();
  for (const mirrored of GEM_SPECS[kind].flippable ? [false, true] : [false]) {
    for (let turns = 0; turns < 4; turns += 1) {
      const candidate = orientation(turns, mirrored);
      const signature = JSON.stringify(shapeOf(kind, candidate).cells);
      if (!distinct.has(signature)) distinct.set(signature, candidate);
    }
  }
  const placements: Piece[] = [];
  for (const o of distinct.values()) {
    const shape = shapeOf(kind, o);
    for (let row = 0; row <= BOARD_HEIGHT - shape.height; row += 1) {
      for (let col = 0; col <= BOARD_WIDTH - shape.width; col += 1) {
        placements.push({ kind, origin: coord(col, row), orientation: o });
      }
    }
  }
  placementCache.set(kind, placements);
  return placements;
}

// Signatures numériques : plus rapides à comparer que des ensembles de tuples.

const contentIndex = (kind: GemKind): number => CELL_CONTENTS.indexOf(GEM_SPECS[kind].content);

interface PlacementFacts {
  readonly signature: number[]; // (case, contenu, forme)
  readonly colored: number[]; // (case, contenu)
}
const factsCache = new WeakMap<Piece, PlacementFacts>();

function factsOf(p: Piece): PlacementFacts {
  let facts = factsCache.get(p);
  if (facts === undefined) {
    const content = contentIndex(p.kind);
    const signature: number[] = [];
    const colored: number[] = [];
    for (const [key, part] of pieceCells(p)) {
      colored.push(key * 8 + content);
      signature.push((key * 8 + content) * 8 + CELL_SHAPES.indexOf(part));
    }
    facts = { signature, colored };
    factsCache.set(p, facts);
  }
  return facts;
}

const canonical = (values: number[]): string => values.sort((a, b) => a - b).join(",");
const signatureOf = (pieces: readonly Piece[]): string =>
  canonical(pieces.flatMap((p) => factsOf(p).signature));
const coloredOf = (pieces: readonly Piece[]): string =>
  canonical(pieces.flatMap((p) => factsOf(p).colored));

/** Les réponses aux 36 ondes possibles, sous forme de texte comparable. */
function waveTable(pieces: readonly Piece[]): string {
  const board: Board = { pieces };
  return PORTS.map((port) => {
    const { exit, color } = traceRay(board, port.label).result;
    return `${exit ?? "-"}:${color ?? "-"}`;
  }).join("|");
}

/**
 * Faux si une autre disposition légale répond pareil à toutes les questions possibles.
 *
 * Cela arrive rarement, par exemple quand le Corps noir empêche d'atteindre la face qui
 * distinguerait les deux sens d'un parallélogramme : aucun joueur ne pourrait trancher.
 */
export function isDeducible(pieces: readonly Piece[]): boolean {
  const colored = new Set(pieces.flatMap((p) => factsOf(p).colored));
  const coloredText = coloredOf(pieces);
  const candidates = pieces.map((p) =>
    allPlacements(p.kind).filter((other) => factsOf(other).colored.every((key) => colored.has(key))),
  );
  const signature = signatureOf(pieces);
  const waves = waveTable(pieces);

  const rival: Piece[] = [];
  const search = (index: number): boolean => {
    if (index === candidates.length) {
      return (
        signatureOf(rival) !== signature &&
        coloredOf(rival) === coloredText &&
        validatePlacement(rival).length === 0 &&
        waveTable(rival) === waves
      );
    }
    for (const candidate of candidates[index]!) {
      rival[index] = candidate;
      if (search(index + 1)) return true;
    }
    return false;
  };
  return !search(0);
}

/** Seul `random()` est reproduit à l'identique de Python : on n'utilise que lui. */
function pick<T>(rng: PythonRandom, items: readonly T[]): T {
  return items[Math.trunc(rng.random() * items.length)]!;
}

/**
 * Tire un plateau secret valide ; même seed et mêmes extensions = même plateau, y compris
 * avec la version Python du jeu.
 *
 * Tirage par rejet : chaque disposition légale et déductible a la même probabilité.
 */
export function generateBoard(seed: string | number, options: GameOptions = DEFAULT_OPTIONS): Board {
  const rng = new PythonRandom(normalizeSeed(seed));
  const kinds = gemKinds(options);
  for (let attempt = 0; attempt < 100_000; attempt += 1) {
    const pieces = kinds.map((kind) => pick(rng, allPlacements(kind)));
    if (validatePlacement(pieces, kinds).length === 0 && isDeducible(pieces)) return { pieces };
  }
  throw new Error("Impossible de générer un plateau valide.");
}

/** Compare ce qui est visible case par case (couleur et forme). */
export function checkSolution(secret: Board, pieces: readonly Piece[]): boolean {
  return pieces.length === secret.pieces.length && signatureOf(pieces) === signatureOf(secret.pieces);
}

// ------------------------------------------------------------------ Hypothèses

/** Feuille de solutions du joueur : gemmes supposées et annotations. */
export class Hypothesis {
  readonly kinds: readonly GemKind[];
  readonly #pieces = new Map<GemKind, Piece>();
  readonly #orientations = new Map<GemKind, Orientation>();
  readonly #notes = new Map<number, { cell: Coord; mark: NoteMark }>();

  constructor(kinds: readonly GemKind[]) {
    this.kinds = [...kinds];
    for (const kind of kinds) this.#orientations.set(kind, NO_ROTATION);
  }

  get pieces(): Piece[] {
    return this.kinds.flatMap((k) => {
      const p = this.#pieces.get(k);
      return p === undefined ? [] : [p];
    });
  }

  piece(kind: GemKind): Piece | undefined {
    return this.#pieces.get(kind);
  }

  orientation(kind: GemKind): Orientation {
    return this.#orientations.get(kind) ?? NO_ROTATION;
  }

  unplaced(): GemKind[] {
    return this.kinds.filter((k) => !this.#pieces.has(k));
  }

  pieceAt(cell: Coord): Piece | undefined {
    const key = keyOf(cell);
    for (const p of this.#pieces.values()) if (pieceCells(p).has(key)) return p;
    return undefined;
  }

  /** Dans le plateau et sans chevauchement (les autres règles sont signalées à part). */
  #fits(p: Piece): boolean {
    const own = pieceCells(p);
    if (!pieceCoords(p).every(isInside)) return false;
    for (const other of this.#pieces.values()) {
      if (other.kind === p.kind) continue;
      const theirs = pieceCells(other);
      if ([...own.keys()].some((key) => theirs.has(key))) return false;
    }
    return true;
  }

  static #clamped(kind: GemKind, o: Orientation, col: number, row: number): Piece {
    const shape = shapeOf(kind, o);
    return {
      kind,
      origin: coord(
        Math.max(0, Math.min(col, BOARD_WIDTH - shape.width)),
        Math.max(0, Math.min(row, BOARD_HEIGHT - shape.height)),
      ),
      orientation: o,
    };
  }

  /**
   * Pose envisagée sous le curseur et indication de sa faisabilité.
   *
   * La case `target` reçoit une partie pleine de la gemme (sauf contre un bord),
   * jamais un coin vide de sa boîte englobante.
   */
  preview(kind: GemKind, target: Coord): { piece: Piece; fits: boolean } {
    const o = this.orientation(kind);
    const shape = shapeOf(kind, o);
    let best = shape.cells[0]!;
    let bestDistance = Infinity;
    let bestIsPartial = true;
    for (const c of shape.cells) {
      const distance =
        Math.abs(c.x - (shape.width - 1) / 2) + Math.abs(c.y - (shape.height - 1) / 2);
      const partial = c.part !== "FULL";
      if (distance < bestDistance || (distance === bestDistance && bestIsPartial && !partial)) {
        [best, bestDistance, bestIsPartial] = [c, distance, partial];
      }
    }
    const placed = Hypothesis.#clamped(kind, o, target.col - best.x, target.row - best.y);
    return { piece: placed, fits: this.#fits(placed) };
  }

  place(p: Piece): boolean {
    if (!this.kinds.includes(p.kind) || !this.#fits(p)) return false;
    this.#pieces.set(p.kind, p);
    this.#orientations.set(p.kind, p.orientation);
    return true;
  }

  remove(kind: GemKind): Piece | undefined {
    const removed = this.#pieces.get(kind);
    this.#pieces.delete(kind);
    return removed;
  }

  #reorient(kind: GemKind, o: Orientation): boolean {
    const current = this.#pieces.get(kind);
    if (current === undefined) {
      this.#orientations.set(kind, o);
      return true;
    }
    const [before, after] = [pieceShape(current), shapeOf(kind, o)];
    const moved = Hypothesis.#clamped(
      kind,
      o,
      current.origin.col + Math.trunc((before.width - after.width) / 2),
      current.origin.row + Math.trunc((before.height - after.height) / 2),
    );
    return this.place(moved);
  }

  /** Quart de tour ; refusé si la gemme posée en chevaucherait une autre. */
  rotate(kind: GemKind): boolean {
    return this.#reorient(kind, rotated(this.orientation(kind)));
  }

  flip(kind: GemKind): boolean {
    if (!GEM_SPECS[kind].flippable) return false;
    return this.#reorient(kind, flipped(this.orientation(kind)));
  }

  clear(): void {
    this.#pieces.clear();
    this.#notes.clear();
  }

  note(cell: Coord): NoteMark {
    return this.#notes.get(keyOf(cell))?.mark ?? "NONE";
  }

  notes(): { cell: Coord; mark: NoteMark }[] {
    return [...this.#notes.values()];
  }

  cycleNote(cell: Coord): void {
    const mark = nextNote(this.note(cell));
    if (mark === "NONE") this.#notes.delete(keyOf(cell));
    else this.#notes.set(keyOf(cell), { cell, mark });
  }

  clearNote(cell: Coord): void {
    this.#notes.delete(keyOf(cell));
  }

  issues(): PlacementIssue[] {
    return validatePlacement(this.pieces);
  }
}

// ------------------------------------------------------------------ Partie

/** Action de jeu demandée alors que la partie est terminée. */
export class GameOverError extends Error {
  override name = "GameOverError";
}

/** Tentative de consulter la solution avant la fin de la partie. */
export class SecretError extends Error {
  override name = "SecretError";
}

/** Une partie en solitaire : le programme tient le rôle du maître du jeu. */
export class GameSession {
  readonly seed: string;
  readonly options: GameOptions;
  readonly history: History;
  readonly hypothesis: Hypothesis;
  attemptsLeft: number;
  status: GameStatus = "PLAYING";
  readonly #board: Board;

  constructor(
    seed: string | number,
    options: GameOptions = DEFAULT_OPTIONS,
    clock: Clock = () => new Date(),
    board: Board | null = null,
  ) {
    this.seed = normalizeSeed(seed);
    this.options = options;
    this.#board = board ?? generateBoard(this.seed, options);
    this.history = new History(clock);
    this.hypothesis = new Hypothesis(gemKinds(options));
    this.attemptsLeft = options.maxAttempts;
  }

  get gameCode(): string {
    return formatGameCode(this.seed, this.options);
  }

  get isOver(): boolean {
    return this.status !== "PLAYING";
  }

  #requirePlaying(): void {
    if (this.isOver) throw new GameOverError("La partie est terminée.");
  }

  /**
   * Émet une onde. Retourne l'entrée d'historique et « est-ce un nouveau tour ? ».
   *
   * Redemander une réponse connue est gratuit ; comme les ondes sont réversibles,
   * cela vaut aussi pour un point de sortie déjà annoncé.
   */
  fire(entry: string): { entry: HistoryEntry; isNew: boolean } {
    const known = this.history.waveAtPort(entry);
    if (known !== undefined) return { entry: known, isNew: false };
    this.#requirePlaying();
    return { entry: this.history.addWave(traceRay(this.#board, entry).result), isNew: true };
  }

  /** Interroge une case (une question déjà posée ne coûte rien). */
  probe(cell: Coord): { entry: HistoryEntry; isNew: boolean } {
    const known = this.history.findCell(cell);
    if (known !== undefined) return { entry: known, isNew: false };
    this.#requirePlaying();
    return { entry: this.history.addCell(probeCell(this.#board, cell)), isNew: true };
  }

  /** Propose la disposition actuelle de la feuille de solutions. */
  submit(): SubmitOutcome {
    this.#requirePlaying();
    const pieces = this.hypothesis.pieces;
    const issues = validatePlacement(pieces, gemKinds(this.options));
    if (issues.length > 0) return { accepted: false, correct: false, issues };
    const correct = checkSolution(this.#board, pieces);
    this.history.addProposal(correct);
    if (correct) {
      this.status = "WON";
    } else {
      this.attemptsLeft -= 1;
      if (this.attemptsLeft === 0) this.status = "LOST";
    }
    return { accepted: true, correct, issues: [] };
  }

  giveUp(): void {
    this.#requirePlaying();
    this.status = "LOST";
  }

  solution(): Board {
    if (!this.isOver) throw new SecretError("La solution reste cachée tant que la partie continue.");
    return this.#board;
  }

  revealTrace(entry: string): RayTrace {
    return traceRay(this.solution(), entry);
  }
}

/** Libellé affichable d'une couleur d'onde. */
export const waveLabel = (color: WaveColor): string => WAVE_LABELS[color];
