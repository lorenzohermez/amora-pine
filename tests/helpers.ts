import type { Board, GemKind, Piece, WaveColor } from "../src/engine/index.ts";
import { piece, traceRay, validatePlacement } from "../src/engine/index.ts";

export const BLUE: GemKind = "blue_triangle";
export const WHITE: GemKind = "white_triangle";
export const RED: GemKind = "red_parallelogram";
export const YELLOW: GemKind = "yellow_triangle";
export const RHOMBUS: GemKind = "white_rhombus";
export const DIAMOND: GemKind = "diamond";
export const BLACK: GemKind = "black_body";

export { piece };

export const board = (...pieces: Piece[]): Board => ({ pieces });

export function answer(b: Board, entry: string): [string | null, WaveColor | null] {
  const { exit, color } = traceRay(b, entry).result;
  return [exit, color];
}

export const codes = (pieces: Piece[]): Set<string> =>
  new Set(validatePlacement(pieces).map((issue) => issue.code));

export const ALL_OPTIONS = [false, true].flatMap((diamond) =>
  [false, true].map((blackBody) => ({ diamond, blackBody, maxAttempts: 2 })),
);
