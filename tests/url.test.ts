import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { gameFromLocation, shareUrl } from "../src/controller/url.ts";
import { formatGameCode, gameOptions } from "../src/engine/index.ts";

describe("liens de défi", () => {
  test("lecture d'une adresse", () => {
    assert.deepStrictEqual(gameFromLocation("?seed=amora"), { seed: "AMORA", options: gameOptions() });
    assert.deepStrictEqual(gameFromLocation("?seed=amora%23DN"), {
      seed: "AMORA",
      options: gameOptions({ diamond: true, blackBody: true }),
    });
    assert.deepStrictEqual(gameFromLocation("?seed=amora", "#d"), {
      seed: "AMORA",
      options: gameOptions({ diamond: true }),
    });
  });

  test("adresses sans partie exploitable", () => {
    assert.equal(gameFromLocation(""), null);
    assert.equal(gameFromLocation("?seed="), null);
    assert.equal(gameFromLocation("?seed=%20"), null);
    assert.equal(gameFromLocation("?seed=%23D"), null);
    assert.equal(gameFromLocation("?autre=1", "#DN"), null);
  });

  test("le lien partagé se relit à l'identique", () => {
    for (const options of [gameOptions(), gameOptions({ diamond: true }), gameOptions({ blackBody: true, diamond: true })]) {
      for (const seed of ["K7Q2MX", "défi 42", "a&b=c#d"]) {
        const code = formatGameCode(seed, options);
        const link = new URL(shareUrl("https://exemple.github.io/amora/", code));
        const read = gameFromLocation(link.search, link.hash);
        assert.deepStrictEqual(read && formatGameCode(read.seed, read.options), code);
      }
    }
  });
});
