/** Le générateur doit reproduire exactement `random.Random(chaîne)` de Python. */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";

import { normalizeSeed } from "../src/engine/index.ts";
import { PythonRandom, sha512 } from "../src/engine/prng.ts";
import { reference } from "./reference.ts";

describe("SHA-512 maison", () => {
  const inputs = ["", "a", "abc", "AMORA", "x".repeat(111), "x".repeat(112), "x".repeat(127), "x".repeat(128), "é".repeat(200)];
  for (const input of inputs) {
    test(`empreinte de ${input.length} caractère(s)`, () => {
      const expected = createHash("sha512").update(input).digest("hex");
      const actual = Buffer.from(sha512(new TextEncoder().encode(input))).toString("hex");
      assert.equal(actual, expected);
    });
  }
});

describe("Mersenne Twister compatible Python", () => {
  for (const { seed, values } of reference.random) {
    test(`1500 tirages de random() pour la seed ${JSON.stringify(seed).slice(0, 20)}`, () => {
      const rng = new PythonRandom(normalizeSeed(seed));
      assert.deepStrictEqual(values.map(() => rng.random()), values);
    });
  }

  test("random() reste dans [0, 1[", () => {
    const rng = new PythonRandom("BORNES");
    for (let i = 0; i < 100_000; i += 1) {
      const value = rng.random();
      assert.ok(value >= 0 && value < 1);
    }
  });
});
