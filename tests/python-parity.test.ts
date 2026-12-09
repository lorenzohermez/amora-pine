/** Mêmes seeds, mêmes mines et mêmes réponses que la version Python du jeu. */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { GemKind } from "../src/engine/index.ts";
import {
  formatGameCode,
  gameOptions,
  generateBoard,
  isDeducible,
  normalizeSeed,
  parseGameCode,
  piece,
  traceRay,
} from "../src/engine/index.ts";
import { reference } from "./reference.ts";

describe("parité avec la version Python", () => {
  test("normalisation des seeds", () => {
    for (const { input, output } of reference.normalize) {
      if (output === null) assert.throws(() => normalizeSeed(input), RangeError, JSON.stringify(input));
      else assert.equal(normalizeSeed(input), output, JSON.stringify(input));
    }
  });

  test("lecture des codes de partie", () => {
    for (const { input, output } of reference.codes) {
      if (output === null) {
        assert.throws(() => parseGameCode(input), RangeError);
        continue;
      }
      const { seed, options } = parseGameCode(input);
      assert.deepStrictEqual({ seed, diamond: options.diamond, blackBody: options.blackBody }, output, input);
    }
  });

  test(`${reference.boards.length} mines identiques, avec leurs 36 réponses d'onde`, () => {
    for (const expected of reference.boards) {
      const options = gameOptions({ diamond: expected.diamond, blackBody: expected.blackBody });
      const label = `${JSON.stringify(expected.seed)} ${expected.code}`;
      const board = generateBoard(expected.seed, options);
      assert.deepStrictEqual(
        board.pieces,
        expected.pieces.map((p) => piece(p.kind as GemKind, p.col, p.row, p.turns, p.mirrored)),
        label,
      );
      assert.equal(formatGameCode(expected.seed, options), expected.code, label);
      assert.equal(isDeducible(board.pieces), expected.deducible, label);
      const waves = expected.waves.map(([entry]) => {
        const { exit, color } = traceRay(board, entry).result;
        return [entry, exit, color];
      });
      assert.deepStrictEqual(waves, expected.waves, label);
    }
  });
});
