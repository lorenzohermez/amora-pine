/**
 * Géométrie d'affichage : conversion cases -> coordonnées du dessin et tracés animés.
 *
 * Pur calcul, sans React ni DOM. Aucune règle de jeu ici : les trajectoires viennent du moteur,
 * ce module se contente de les convertir en segments à dessiner.
 */

import type {
  CellShape,
  Coord,
  PathPoint,
  Port,
  RayResult,
  RayTrace,
  Shape,
  WaveColor,
} from "../engine/index.ts";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  DIRECTIONS,
  PORTS,
  coord,
  dx,
  dy,
  hasSolidSide,
  opposite,
  portDirection,
  solidSides,
} from "../engine/index.ts";

/** Le dessin est vectoriel : ces unités sont arbitraires, l'écran fait la mise à l'échelle. */
export const CELL = 60;
export const PORT_SIZE = 52;
export const PORT_GAP = 8;
export const MARGIN = PORT_GAP + PORT_SIZE + PORT_GAP;
export const BOARD_W = BOARD_WIDTH * CELL;
export const BOARD_H = BOARD_HEIGHT * CELL;
export const VIEW_W = BOARD_W + 2 * MARGIN;
export const VIEW_H = BOARD_H + 2 * MARGIN;

export const PULSE_SECONDS = 1.3;
export const PATH_CELLS_PER_SECOND = 22;

export type Point = readonly [number, number];

export const cellOrigin = (cell: Coord): Point => [MARGIN + cell.col * CELL, MARGIN + cell.row * CELL];

/** Case sous un point du dessin, ou `null` hors du plateau. */
export function cellAtPoint(x: number, y: number): Coord | null {
  const col = Math.floor((x - MARGIN) / CELL);
  const row = Math.floor((y - MARGIN) / CELL);
  return col >= 0 && col < BOARD_WIDTH && row >= 0 && row < BOARD_HEIGHT ? coord(col, row) : null;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export function portRect(port: Port): Rect {
  const inset = (CELL - PORT_SIZE) / 2;
  const alongX = MARGIN + port.index * CELL + inset;
  const alongY = MARGIN + port.index * CELL + inset;
  switch (port.side) {
    case "TOP":
      return { x: alongX, y: MARGIN - PORT_GAP - PORT_SIZE, size: PORT_SIZE };
    case "BOTTOM":
      return { x: alongX, y: MARGIN + BOARD_H + PORT_GAP, size: PORT_SIZE };
    case "LEFT":
      return { x: MARGIN - PORT_GAP - PORT_SIZE, y: alongY, size: PORT_SIZE };
    default:
      return { x: MARGIN + BOARD_W + PORT_GAP, y: alongY, size: PORT_SIZE };
  }
}

export const portCenter = (port: Port): Point => {
  const r = portRect(port);
  return [r.x + r.size / 2, r.y + r.size / 2];
};

/** Sommets du polygone d'une partie de case dont le coin haut-gauche est en (x, y). */
export function cellPolygon(x: number, y: number, size: number, part: CellShape): Point[] {
  const topLeft: Point = [x, y];
  const topRight: Point = [x + size, y];
  const bottomLeft: Point = [x, y + size];
  const bottomRight: Point = [x + size, y + size];
  switch (part) {
    case "FULL":
      return [topLeft, topRight, bottomRight, bottomLeft];
    case "NW":
      return [topLeft, topRight, bottomLeft];
    case "NE":
      return [topLeft, topRight, bottomRight];
    case "SE":
      return [topRight, bottomRight, bottomLeft];
    default:
      return [topLeft, bottomRight, bottomLeft];
  }
}

export type Segment = readonly [Point, Point];

/** Contour extérieur d'une pièce (sans les lignes internes entre ses cases). */
export function outlineSegments(shape: Shape, x: number, y: number, size: number): Segment[] {
  const occupied = new Map(shape.cells.map((c) => [`${c.x},${c.y}`, c.part]));
  const segments: Segment[] = [];
  for (const { x: cx, y: cy, part } of shape.cells) {
    const left = x + cx * size;
    const top = y + cy * size;
    const right = left + size;
    const bottom = top + size;
    const edges = {
      N: [[left, top], [right, top]],
      E: [[right, top], [right, bottom]],
      S: [[left, bottom], [right, bottom]],
      W: [[left, top], [left, bottom]],
    } as const;
    for (const side of solidSides(part)) {
      const neighbour = occupied.get(`${cx + dx(side)},${cy + dy(side)}`);
      if (neighbour === undefined || !hasSolidSide(neighbour, opposite(side))) {
        segments.push(edges[side]);
      }
    }
    if (part === "NW" || part === "SE") segments.push([[left, bottom], [right, top]]);
    else if (part === "NE" || part === "SW") segments.push([[left, top], [right, bottom]]);
  }
  return segments;
}

/** Boîte englobante d'une forme, en cases. */
export const shapeBox = (shape: Shape): { width: number; height: number } => ({
  width: shape.width,
  height: shape.height,
});

// ------------------------------------------------------------------ Trajectoires

export interface DrawnSegment {
  readonly from: Point;
  readonly to: Point;
  readonly color: WaveColor;
}

export interface RevealedPath {
  readonly segments: readonly DrawnSegment[];
  /** Pointe de l'onde en cours de tracé, `null` quand le trajet est entièrement dessiné. */
  readonly head: Point | null;
}

const toPixels = (p: PathPoint): Point => [MARGIN + p.x * CELL, MARGIN + p.y * CELL];

/** Longueur totale d'un trajet, en unités du dessin. */
export function pathLength(trace: RayTrace): number {
  let total = 0;
  for (let i = 0; i < trace.path.length - 1; i += 1) {
    const [x0, y0] = toPixels(trace.path[i]!);
    const [x1, y1] = toPixels(trace.path[i + 1]!);
    total += Math.hypot(x1 - x0, y1 - y0);
  }
  return total;
}

/** Trajet jusqu'à la distance `reach` (en unités du dessin) ; `null` le dessine en entier. */
export function revealPath(trace: RayTrace, reach: number | null): RevealedPath {
  const points = trace.path.map(toPixels);
  let left = reach ?? Number.POSITIVE_INFINITY;
  let head: Point = points[0]!;
  const segments: DrawnSegment[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    if (left <= 0) break;
    const [x0, y0] = points[i]!;
    const [x1, y1] = points[i + 1]!;
    const length = Math.hypot(x1 - x0, y1 - y0);
    const share = length === 0 ? 1 : Math.min(1, left / length);
    head = [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share];
    segments.push({ from: [x0, y0], to: head, color: trace.path[i]!.color });
    left -= length;
  }
  return { segments, head: reach !== null && left <= 0 ? head : null };
}

// ------------------------------------------------------------------ Retour visuel d'un tir

export interface PulseFrame {
  readonly center: Point;
  readonly radius: number;
  readonly opacity: number;
  readonly color: WaveColor | "ABSORBED";
  /** Vrai pour l'anneau de l'onde absorbée (pas de point plein). */
  readonly ringOnly: boolean;
}

/**
 * Retour visuel d'un tir sans rien révéler de l'intérieur de la mine : un point entre un peu
 * sur le plateau depuis l'entrée, puis revient de la sortie (ou s'éteint si l'onde est absorbée).
 * `elapsed` est en secondes ; `null` une fois l'animation terminée.
 */
export function pulseFrame(result: RayResult, elapsed: number): PulseFrame | null {
  const progress = Math.min(1, elapsed / PULSE_SECONDS);
  if (elapsed >= PULSE_SECONDS) return null;
  const incoming = progress < 0.5;
  const local = incoming ? progress * 2 : progress * 2 - 1;
  const label = incoming || result.exit === null ? result.entry : result.exit;
  const port = PORTS.find((p) => p.label === label);
  if (port === undefined) return null;
  const [startX, startY] = portCenter(port);
  const inward = portDirection(port);
  const depth = PORT_SIZE / 2 + PORT_GAP + CELL * 0.6;
  let travel = incoming ? local : 1 - local;
  if (!incoming && result.exit === null) travel = 1; // le signal ne revient pas
  const center: Point = [startX + dx(inward) * depth * travel, startY + dy(inward) * depth * travel];
  if (!incoming && result.color === null) {
    return { center, radius: 4 + 34 * (1 - local), opacity: 0.86, color: "ABSORBED", ringOnly: true };
  }
  return {
    center,
    radius: 10 + 34 * local,
    opacity: (230 / 255) * (1 - local),
    color: incoming ? "TRANSPARENT" : (result.color ?? "TRANSPARENT"),
    ringOnly: false,
  };
}

/** Direction de l'ordre N, E, S, O : exportée pour les tests de cohérence. */
export const DIRECTION_ORDER = DIRECTIONS;
