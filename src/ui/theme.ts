/** Couleurs d'affichage des gemmes et des ondes (les couleurs de l'interface sont dans styles.css). */

import type { CellContent, GemKind, NoteMark, Pigment, WaveColor } from "../engine/index.ts";

export const WAVE_CSS: Readonly<Record<WaveColor, string>> = {
  TRANSPARENT: "#bec0cd",
  RED: "#d6343a",
  YELLOW: "#f8ca18",
  BLUE: "#2668d6",
  WHITE: "#f6f8fc",
  PINK: "#f494b4",
  LIGHT_YELLOW: "#fdf1a0",
  LIGHT_BLUE: "#8cd0f6",
  ORANGE: "#f0801a",
  VIOLET: "#883eba",
  GREEN: "#26984a",
  LIGHT_ORANGE: "#fac086",
  LIGHT_VIOLET: "#c4a4e8",
  LIGHT_GREEN: "#a4e498",
  BLACK: "#08080a",
  GRAY: "#828288",
};

export const PIGMENT_COLOR: Readonly<Record<Pigment, WaveColor>> = {
  RED: "RED",
  YELLOW: "YELLOW",
  BLUE: "BLUE",
  WHITE: "WHITE",
};

export const GEM_CSS: Readonly<Record<GemKind, string>> = {
  blue_triangle: "#2e70d8",
  white_triangle: "#e6eaf2",
  red_parallelogram: "#d03a40",
  yellow_triangle: "#f2c224",
  white_rhombus: "#e6eaf2",
  diamond: "#92dae4",
  black_body: "#0a0a0e",
};

export const CONTENT_CSS: Readonly<Record<Exclude<CellContent, "EMPTY">, string>> = {
  RED: GEM_CSS.red_parallelogram,
  YELLOW: GEM_CSS.yellow_triangle,
  BLUE: GEM_CSS.blue_triangle,
  WHITE: GEM_CSS.white_triangle,
  DIAMOND: GEM_CSS.diamond,
  ABSORBED: GEM_CSS.black_body,
};

export const NOTE_CSS: Readonly<Record<Exclude<NoteMark, "NONE" | "EMPTY" | "MAYBE">, string>> = {
  RED: GEM_CSS.red_parallelogram,
  YELLOW: GEM_CSS.yellow_triangle,
  BLUE: GEM_CSS.blue_triangle,
  WHITE: GEM_CSS.white_triangle,
};

export const DARK_TEXT = "#18141c";
export const LIGHT_TEXT = "#ece8f2";

/** Couleur de texte lisible sur un fond donné (même seuil de luminance que la version Pygame). */
export function readableOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  return 0.299 * r + 0.587 * g + 0.114 * b > 135 ? DARK_TEXT : LIGHT_TEXT;
}
