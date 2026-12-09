import { readFileSync } from "node:fs";

/** Données produites par le moteur Python (voir tools/gen_python_reference.py). */
export interface Reference {
  random: { seed: string; values: number[] }[];
  normalize: { input: string | number; output: string | null }[];
  codes: { input: string; output: { seed: string; diamond: boolean; blackBody: boolean } | null }[];
  boards: {
    seed: string;
    diamond: boolean;
    blackBody: boolean;
    code: string;
    pieces: { kind: string; col: number; row: number; turns: number; mirrored: boolean }[];
    deducible: boolean;
    waves: [string, string | null, string | null][];
  }[];
}

export const reference: Reference = JSON.parse(
  readFileSync(new URL("./fixtures/python_reference.json", import.meta.url), "utf8"),
) as Reference;
