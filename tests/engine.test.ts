/** Tests du moteur d'Amora Pine (portage de tests/test_engine.py, sans navigateur ni React). */

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";

import type { Piece, Pigment, WaveColor } from "../src/engine/index.ts";
import {
  ALL_GEM_KINDS,
  BASE_GEMS,
  GEM_SPECS,
  GameOverError,
  GameSession,
  Hypothesis,
  NOTE_MARKS,
  PIGMENTS,
  PORTS,
  SecretError,
  WAVE_COLORS,
  allPlacements,
  checkSolution,
  coord,
  coordLabel,
  entryKind,
  flipped,
  formatGameCode,
  gameOptions,
  generateBoard,
  hiddenGems,
  isDeducible,
  isInside,
  keyOf,
  mirroredShape,
  mixColors,
  normalizeSeed,
  orientation,
  parseGameCode,
  pieceCells,
  pieceCoords,
  probeCell,
  randomSeed,
  resetPlacementCache,
  rotated,
  shapeOf,
  traceRay,
  validatePlacement,
  entrySummary,
} from "../src/engine/index.ts";
import {
  ALL_OPTIONS,
  BLACK,
  BLUE,
  DIAMOND,
  RED,
  RHOMBUS,
  WHITE,
  YELLOW,
  answer,
  board,
  codes,
  piece,
} from "./helpers.ts";

const same: typeof assert.deepStrictEqual = assert.deepStrictEqual;

// ----------------------------------------------------------------------- Couleurs

const R: Pigment = "RED";
const Y: Pigment = "YELLOW";
const B: Pigment = "BLUE";
const W: Pigment = "WHITE";

const MIXES: [Pigment[], WaveColor][] = [
  [[], "TRANSPARENT"],
  [[R], "RED"],
  [[Y], "YELLOW"],
  [[B], "BLUE"],
  [[W], "WHITE"],
  [[R, W], "PINK"],
  [[Y, W], "LIGHT_YELLOW"],
  [[B, W], "LIGHT_BLUE"],
  [[R, Y], "ORANGE"],
  [[R, B], "VIOLET"],
  [[Y, B], "GREEN"],
  [[R, Y, W], "LIGHT_ORANGE"],
  [[R, B, W], "LIGHT_VIOLET"],
  [[Y, B, W], "LIGHT_GREEN"],
  [[R, Y, B], "BLACK"],
  [[R, Y, B, W], "GRAY"],
];

describe("couleurs", () => {
  for (const [pigments, expected] of MIXES) {
    test(`mélange ${pigments.join("+") || "rien"} = ${expected}`, () => {
      assert.equal(mixColors(pigments), expected);
      assert.equal(mixColors([...pigments].reverse()), expected);
      assert.equal(mixColors([...pigments, ...pigments]), expected); // un second contact ne compte pas
    });
  }

  test("la table couvre toutes les combinaisons", () => {
    const subsets = Array.from({ length: 16 }, (_, mask) =>
      PIGMENTS.filter((_, bit) => (mask >> bit) & 1),
    );
    same(new Set(subsets.map(mixColors)), new Set(WAVE_COLORS));
  });
});

// ----------------------------------------------------------------------- Géométrie

describe("géométrie", () => {
  const SHAPES: [typeof BLUE, number, number][] = [
    [BLUE, 4, 4],
    [WHITE, 4, 4],
    [RED, 2, 4],
    [YELLOW, 2, 4],
    [RHOMBUS, 2, 1],
    [DIAMOND, 1, 4],
    [BLACK, 2, 2],
  ];
  for (const [kind, area, orientations] of SHAPES) {
    test(`forme ${kind} : aire ${area}, ${orientations} orientation(s)`, () => {
      const cells = shapeOf(kind, orientation()).cells;
      assert.equal(cells.reduce((sum, c) => sum + (c.part === "FULL" ? 1 : 0.5), 0), area);
      const distinct = new Set<string>();
      for (let t = 0; t < 4; t += 1) {
        for (const m of [false, true]) distinct.add(JSON.stringify(shapeOf(kind, orientation(t, m)).cells));
      }
      assert.equal(distinct.size, orientations);
    });
  }

  test("opérations d'orientation", () => {
    const start = orientation();
    same(rotated(rotated(rotated(rotated(start)))), start);
    for (let turns = 0; turns < 4; turns += 1) {
      for (const mirrored of [false, true]) {
        const o = orientation(turns, mirrored);
        same(flipped(flipped(o)), o);
        const before = shapeOf(RED, o);
        const after = shapeOf(RED, flipped(o));
        const expected = before.cells.map(({ x, y, part }) => ({
          x: before.width - 1 - x,
          y,
          part: mirroredShape(part),
        }));
        const key = (c: { x: number; y: number; part: string }): string => `${c.x},${c.y},${c.part}`;
        same(new Set(after.cells.map(key)), new Set(expected.map(key)));
      }
    }
  });

  test("étiquettes des points du bord", () => {
    assert.equal(PORTS.length, 36);
    same(
      PORTS.map((p) => p.label),
      [...Array.from({ length: 18 }, (_, i) => String(i + 1)), ..."ABCDEFGHIJKLMNOPQR"],
    );
  });

  test("étiquettes des cases", () => {
    assert.equal(coordLabel(coord(0, 0)), "A1");
    assert.equal(coordLabel(coord(3, 4)), "E4");
    assert.equal(coordLabel(coord(9, 7)), "H10");
    assert.throws(() => coordLabel(coord(10, 0)), RangeError);
  });
});

// ----------------------------------------------------------------------- Ondes

describe("ondes", () => {
  for (const [entry, exit] of [["1", "I"], ["10", "R"], ["I", "1"], ["A", "11"], ["H", "18"], ["14", "D"]]) {
    test(`plateau vide : ${entry} -> ${exit}`, () => {
      same(answer(board(), entry!), [exit, "TRANSPARENT"]);
    });
  }

  for (const [entry, exit] of [["1", "B"], ["B", "1"], ["A", "2"], ["2", "A"], ["11", "3"], ["12", "4"], ["I", "I"]]) {
    test(`pentes et faces planes : ${entry} -> ${exit}`, () => {
      same(answer(board(piece(BLUE, 0, 0)), entry!), [exit, "BLUE"]);
    });
  }

  for (const entry of ["I", "J", "K", "L"]) {
    test(`retour immédiat à l'entrée ${entry}`, () => {
      same(answer(board(piece(BLUE, 0, 6)), entry), [entry, "BLUE"]); // base contre le bord inférieur
    });
  }

  test("deux gemmes mélangent leurs couleurs le long du trajet", () => {
    const b = board(piece(BLUE, 0, 2), piece(RHOMBUS, 0, 0));
    same(validatePlacement(b.pieces), []);
    const trace = traceRay(b, "C");
    same([trace.result.exit, trace.result.color], ["12", "LIGHT_BLUE"]);
    same(trace.hits, [BLUE, RHOMBUS]);
    same(trace.path, [
      { x: 0, y: 2.5, color: "TRANSPARENT" },
      { x: 1.5, y: 2.5, color: "BLUE" },
      { x: 1.5, y: 1.5, color: "LIGHT_BLUE" },
      { x: 10, y: 1.5, color: "LIGHT_BLUE" },
    ]);
    same(answer(b, "12"), ["C", "LIGHT_BLUE"]);
  });

  test("une même couleur deux fois ne compte qu'une fois", () => {
    same(answer(board(piece(WHITE, 0, 2), piece(RHOMBUS, 0, 0)), "C"), ["12", "WHITE"]);
  });

  test("déviation puis face plane : retour à l'entrée", () => {
    const b = board(piece(BLUE, 0, 2), piece(YELLOW, 0, 0, 2));
    same(validatePlacement(b.pieces), []);
    const trace = traceRay(b, "C");
    same([trace.result.exit, trace.result.color], ["C", "GREEN"]);
    same(trace.hits, [BLUE, YELLOW, BLUE]);
  });

  test("le diamant dévie sans colorer", () => {
    const b = board(piece(DIAMOND, 4, 3));
    same(answer(b, "5"), ["D", "TRANSPARENT"]);
    same(answer(b, "M"), ["M", "TRANSPARENT"]); // base plane
  });

  for (const entry of ["5", "6", "D", "14", "M", "N"]) {
    test(`le corps noir absorbe (entrée ${entry})`, () => {
      const trace = traceRay(board(piece(BLACK, 4, 3)), entry);
      assert.equal(trace.result.exit, null);
      assert.equal(trace.result.color, null);
    });
  }

  test("point d'entrée inconnu", () => {
    assert.throws(() => traceRay(board(), "S"), RangeError);
  });

  for (const [index, options] of ALL_OPTIONS.entries()) {
    test(`les ondes sont réversibles (options ${index})`, () => {
      for (let seed = 0; seed < 60; seed += 1) {
        const b = generateBoard(seed, options);
        for (const port of PORTS) {
          const [exit, color] = answer(b, port.label);
          if (exit !== null) same(answer(b, exit), [port.label, color]);
        }
      }
    });
  }
});

// ----------------------------------------------------------------------- Schémas du livret

// Plateau illustré dans « Déroulement de la partie ».
const RULEBOOK_BOARD = [
  piece(RED, 0, 1),
  piece(BLUE, 7, 0, 3),
  piece(RHOMBUS, 1, 4),
  piece(YELLOW, 3, 6, 1),
  piece(WHITE, 6, 6, 2),
];

type Figure = [Piece[], string, string, WaveColor[]];
// Une entrée par schéma « Couleurs des gemmes » : pièces reportées sur la grille, entrée,
// sortie, puis la teinte du rayon après chaque changement, telle qu'elle est dessinée.
const FIGURES: Record<string, Figure> = {
  "b-orange": [[piece(RED, 1, 1), piece(YELLOW, 3, 2, 2)], "12", "D", ["RED", "ORANGE"]],
  "b-violet": [[piece(RED, 1, 3), piece(BLUE, 4, 3)], "L", "6", ["RED", "VIOLET"]],
  "b-vert": [[piece(BLUE, 0, 3), piece(YELLOW, 4, 3, 2)], "3", "6", ["BLUE", "GREEN"]],
  "b-noir": [
    [piece(BLUE, 2, 1, 2), piece(RED, 4, 4), piece(YELLOW, 6, 1, 2)],
    "E", "7", ["RED", "VIOLET", "BLACK"],
  ],
  "c-rose": [[piece(RED, 3, 5), piece(RHOMBUS, 2, 2)], "F", "14", ["RED", "PINK"]],
  "c-jaune-clair": [
    [piece(YELLOW, 1, 2, 3), piece(WHITE, 3, 2, 2)],
    "3", "M", ["YELLOW", "LIGHT_YELLOW"],
  ],
  "c-bleu-clair": [[piece(BLUE, 1, 4), piece(RHOMBUS, 5, 3)], "4", "N", ["BLUE", "LIGHT_BLUE"]],
  "c-gris": [
    [piece(RED, 0, 1), piece(YELLOW, 1, 3, 3), piece(WHITE, 3, 2, 2), piece(BLUE, 6, 3)],
    "12", "13", ["RED", "ORANGE", "BLACK", "GRAY"],
  ],
  "c-vert-clair": [
    [piece(YELLOW, 1, 3, 3), piece(BLUE, 5, 4), piece(RHOMBUS, 5, 1)],
    "3", "13", ["YELLOW", "GREEN", "LIGHT_GREEN"],
  ],
  "d-jaune-clair": [
    [piece(WHITE, 1, 2, 2), piece(YELLOW, 6, 2, 3)],
    "L", "L", ["WHITE", "LIGHT_YELLOW"],
  ],
  "d-violet": [[piece(BLUE, 1, 3), piece(RED, 6, 2, 1)], "4", "4", ["BLUE", "VIOLET"]],
  "d-vert-clair": [
    [piece(WHITE, 0, 2), piece(BLUE, 4, 3), piece(YELLOW, 5, 0), piece(RHOMBUS, 8, 0)],
    "4", "Q", ["WHITE", "LIGHT_BLUE", "LIGHT_GREEN"],
  ],
};

describe("schémas du livret", () => {
  test("le plateau du livret est un placement légal", () => {
    // Le blanc est entièrement masqué vu de gauche : la règle e vise « tous les bords ».
    same(validatePlacement(RULEBOOK_BOARD, BASE_GEMS), []);
  });

  for (const [entry, exit, color] of [["I", "I", "RED"], ["15", "8", "LIGHT_VIOLET"]] as const) {
    test(`dialogue du livret : ${entry} -> ${exit}`, () => {
      same(answer(board(...RULEBOOK_BOARD), entry), [exit, color]);
    });
  }

  for (const [name, [pieces, entry, exit, colors]] of Object.entries(FIGURES)) {
    test(`figure « ${name} »`, () => {
      const found = codes(pieces);
      for (const forbidden of ["overlap", "side_contact", "out_of_bounds"]) {
        assert.ok(!found.has(forbidden), forbidden);
      }
      const trace = traceRay(board(...pieces), entry);
      same([trace.result.exit, trace.result.color], [exit, colors.at(-1)]);
      const shades = trace.path.map((p) => p.color).filter((c) => c !== "TRANSPARENT");
      same([...new Set(shades)], colors);
    });
  }

  test("figures de placement", () => {
    // c : la gemme dépasse du plateau.
    assert.ok(codes([piece(BLUE, -1, 5, 2)]).has("out_of_bounds"));
    // d, croix : côte à côte le long d'une diagonale.
    assert.ok(codes([piece(RHOMBUS, 4, 5), piece(RED, 5, 6)]).has("overlap"));
    // d, rond : contact par un seul point.
    same(validatePlacement([piece(RED, 5, 6), piece(WHITE, 8, 4, 3)]), []);
  });

  test("le retournement peut être interdit", () => {
    const original = GEM_SPECS[RED];
    const specs = GEM_SPECS as Record<string, unknown>;
    specs[RED] = { ...original, flippable: false };
    resetPlacementCache();
    try {
      assert.ok(!allPlacements(RED).some((p) => p.orientation.mirrored));
      assert.equal(new Set(allPlacements(RED).map((p) => JSON.stringify(pieceCoords(p)))).size > 0, true);
      assert.equal(new Set(allPlacements(RED).map((p) => JSON.stringify(shapeOf(RED, p.orientation).cells))).size, 2);
      assert.equal(new Hypothesis(BASE_GEMS).flip(RED), false);
    } finally {
      specs[RED] = original;
      resetPlacementCache();
    }
  });
});

// ----------------------------------------------------------------------- Cases

describe("cases", () => {
  test("interrogation d'une case", () => {
    const b = board(piece(RED, 0, 0), piece(DIAMOND, 5, 5), piece(BLACK, 7, 2));
    assert.equal(probeCell(b, coord(0, 0)).content, "RED");
    assert.equal(probeCell(b, coord(5, 5)).content, "DIAMOND");
    assert.equal(probeCell(b, coord(8, 2)).content, "ABSORBED");
    assert.equal(probeCell(b, coord(9, 7)).content, "EMPTY");
    assert.throws(() => probeCell(b, coord(-1, 0)), RangeError);
  });
});

// ----------------------------------------------------------------------- Placement

describe("placement", () => {
  test("hors du plateau", () => {
    assert.ok(codes([piece(BLUE, 8, 0)]).has("out_of_bounds"));
  });
  test("toucher le bord est permis", () => {
    same(validatePlacement([piece(BLUE, 6, 6), piece(BLACK, 0, 0)]), []);
  });
  test("chevauchement", () => {
    assert.ok(codes([piece(BLUE, 0, 0), piece(RED, 1, 1)]).has("overlap"));
  });
  test("deux moitiés complémentaires d'une case sont refusées", () => {
    // Les deux pièces se partagent la diagonale de la case (1, 0).
    assert.ok(codes([piece(YELLOW, 0, 0), piece(DIAMOND, 1, 0)]).has("overlap"));
  });
  test("contact par un côté", () => {
    assert.ok(codes([piece(BLACK, 0, 0), piece(YELLOW, 2, 0)]).has("side_contact"));
  });
  test("contact coin à coin permis", () => {
    same(validatePlacement([piece(BLACK, 0, 0), piece(YELLOW, 2, 1)]), []);
  });
  test("contact coin contre côté permis", () => {
    same(validatePlacement([piece(DIAMOND, 0, 0, 2), piece(BLACK, 0, 1)]), []);
  });
  test("gemme masquée", () => {
    const pieces = [
      piece(BLUE, 1, 1, 2),
      piece(WHITE, 1, 3, 1),
      piece(RED, 8, 3, 1, true),
      piece(RHOMBUS, 3, 3),
      piece(DIAMOND, 3, 7, 2),
    ];
    same(hiddenGems(pieces), [RHOMBUS]);
    same(codes(pieces), new Set(["hidden"]));
  });
  test("gemmes manquantes, en double et inattendues", () => {
    const issues = validatePlacement(
      [piece(BLUE, 0, 0), piece(BLUE, 5, 5), piece(DIAMOND, 8, 0)],
      BASE_GEMS,
    );
    const found = new Set(issues.map((i) => i.code));
    for (const code of ["missing", "duplicate", "unexpected"]) assert.ok(found.has(code as never), code);
  });
  test("toutes les poses restent dans le plateau", () => {
    for (const kind of ALL_GEM_KINDS) {
      assert.ok(allPlacements(kind).every((p) => pieceCoords(p).every(isInside)));
    }
  });
});

// ----------------------------------------------------------------------- Seeds

describe("seeds", () => {
  test("même seed, même plateau", () => {
    for (const options of ALL_OPTIONS) {
      same(generateBoard("défi-42", options), generateBoard("défi-42", options));
    }
  });

  test("normalisation", () => {
    same(generateBoard(42), generateBoard("42"));
    same(generateBoard("42"), generateBoard("  42 "));
    same(generateBoard("abc"), generateBoard("ABC"));
    assert.equal(normalizeSeed("é"), normalizeSeed("é"));
    assert.equal(normalizeSeed("﻿abc\r\n"), "ABC");
    assert.throws(() => normalizeSeed("   "), RangeError);
  });

  test("des seeds différentes donnent des mines différentes", () => {
    assert.equal(new Set(Array.from({ length: 50 }, (_, s) => JSON.stringify(generateBoard(s)))).size, 50);
  });

  test("mine de référence stable (garde-fou des défis entre amis)", () => {
    same(
      generateBoard("AMORA"),
      board(
        piece(BLUE, 1, 0, 2),
        piece(WHITE, 0, 2, 0),
        piece(RED, 8, 0, 1),
        piece(YELLOW, 7, 2, 3),
        piece(RHOMBUS, 7, 5),
      ),
    );
  });

  for (const [index, options] of ALL_OPTIONS.entries()) {
    test(`les mines générées respectent les règles (options ${index})`, () => {
      const kinds = [...BASE_GEMS, ...(options.diamond ? [DIAMOND] : []), ...(options.blackBody ? [BLACK] : [])];
      for (let seed = 0; seed < 150; seed += 1) {
        same(validatePlacement(generateBoard(seed, options).pieces, kinds), []);
      }
    });
  }

  test("les mines indiscernables sont détectées et jamais générées", () => {
    // Le corps noir empêche de savoir dans quel sens est posé le parallélogramme.
    const ambiguous = [
      piece(BLUE, 7, 3, 3),
      piece(WHITE, 4, 0),
      piece(RED, 5, 3),
      piece(YELLOW, 3, 5, 3),
      piece(RHOMBUS, 4, 4),
      piece(BLACK, 1, 3, 1),
    ];
    const twin = [...ambiguous.slice(0, 2), piece(RED, 5, 3, 0, true), ...ambiguous.slice(3)];
    same(validatePlacement(ambiguous), []);
    same(validatePlacement(twin), []);
    for (const { label } of PORTS) same(answer(board(...ambiguous), label), answer(board(...twin), label));
    assert.equal(isDeducible(ambiguous), false);
    const generated = generateBoard(40, gameOptions({ blackBody: true }));
    assert.notDeepEqual(generated, board(...ambiguous));
    assert.equal(isDeducible(generated.pieces), true);
  });

  test("aller-retour des codes de partie", () => {
    for (const options of ALL_OPTIONS) {
      same(parseGameCode(formatGameCode("mine7", options)), { seed: "MINE7", options });
    }
    assert.equal(formatGameCode("x", gameOptions({ diamond: true, blackBody: true })), "X#DN");
    same(parseGameCode("abc#d", gameOptions({ blackBody: true })).options, gameOptions({ diamond: true }));
    assert.equal(parseGameCode("abc", gameOptions({ blackBody: true })).options.blackBody, true);
    same(parseGameCode("team#1"), { seed: "TEAM#1", options: gameOptions() });
    assert.throws(() => parseGameCode("#D"), RangeError);
  });

  test("seed aléatoire", () => {
    const seeds = new Set(Array.from({ length: 30 }, () => randomSeed()));
    assert.ok(seeds.size > 25);
    assert.ok([...seeds].every((s) => s.length === 6 && /^[2-9A-HJKMNP-Z]+$/.test(s)));
  });
});

// ----------------------------------------------------------------------- Solution

const CLOCK = (): Date => new Date(Date.UTC(2026, 0, 1, 12, 0));

function fill(session: GameSession, pieces: readonly Piece[]): void {
  session.hypothesis.clear();
  for (const p of pieces) assert.ok(session.hypothesis.place(p));
}
const newSession = (options = gameOptions()): GameSession => new GameSession("AMORA", options, CLOCK);

describe("solution et partie", () => {
  test("vérification de la solution", () => {
    const secret = generateBoard("AMORA");
    assert.ok(checkSolution(secret, secret.pieces));
    assert.ok(!checkSolution(secret, secret.pieces.slice(0, -1)));

    // Le parallélogramme tourné d'un demi-tour occupe exactement les mêmes cases.
    const red = secret.pieces[2]!;
    const twin: Piece = { ...red, orientation: rotated(rotated(red.orientation)) };
    assert.ok(checkSolution(secret, [...secret.pieces.slice(0, 2), twin, ...secret.pieces.slice(3)]));

    const [blue, white] = secret.pieces as [Piece, Piece];
    const swapped: Piece[] = [
      { kind: BLUE, origin: white.origin, orientation: white.orientation },
      { kind: WHITE, origin: blue.origin, orientation: blue.orientation },
      ...secret.pieces.slice(2),
    ];
    assert.ok(!checkSolution(secret, swapped));
  });

  test("les questions déjà posées sont gratuites", () => {
    const session = newSession();
    const first = session.fire("A");
    assert.ok(first.isNew && first.entry.turn === 1 && first.entry.wave !== undefined);
    same(session.fire("A"), { entry: first.entry, isNew: false });
    const exit = first.entry.wave!.exit!;
    same(session.fire(exit), { entry: first.entry, isNew: false }); // onde réversible
    const cell = session.probe(coord(3, 4));
    assert.ok(cell.isNew && cell.entry.turn === 2);
    same(session.probe(coord(3, 4)), { entry: cell.entry, isNew: false });
    assert.equal(session.history.length, 2);
  });

  test("la solution reste secrète pendant la partie", () => {
    const session = newSession();
    assert.throws(() => session.solution(), SecretError);
    assert.throws(() => session.revealTrace("A"), SecretError);
    session.giveUp();
    assert.equal(session.status, "LOST");
    assert.equal(session.revealTrace("A").result.entry, "A");
    same(session.solution(), generateBoard("AMORA"));
  });

  test("une proposition irrégulière ne coûte rien", () => {
    const session = newSession();
    const outcome = session.submit();
    assert.equal(outcome.accepted, false);
    same(new Set(outcome.issues.map((i) => i.code)), new Set(["missing"]));
    assert.equal(session.attemptsLeft, 2);
    assert.equal(session.history.length, 0);
  });

  test("une proposition correcte gagne", () => {
    const session = newSession();
    fill(session, generateBoard("AMORA").pieces);
    assert.ok(session.submit().correct);
    assert.equal(session.status, "WON");
    assert.equal(session.history.entries.at(-1)!.proposalCorrect, true);
    assert.throws(() => session.fire("A"), GameOverError);
    assert.throws(() => session.submit(), GameOverError);
  });

  for (const maxAttempts of [1, 2]) {
    test(`les propositions fausses font perdre (${maxAttempts} tentative(s))`, () => {
      const session = newSession(gameOptions({ maxAttempts }));
      fill(session, generateBoard("AUTRE").pieces);
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        assert.equal(session.status, "PLAYING");
        const outcome = session.submit();
        assert.ok(outcome.accepted && !outcome.correct);
        assert.equal(session.attemptsLeft, maxAttempts - attempt - 1);
      }
      assert.equal(session.status, "LOST");
    });
  }

  test("filtrage de l'historique", () => {
    const session = newSession();
    const { entry: wave } = session.fire("1");
    session.probe(coord(1, 2));
    const history = session.history;
    same([...history].map(entryKind), ["WAVE", "CELL"]);
    same(history.filter({ kind: "WAVE" }), [wave]);
    same(history.filter({ color: wave.wave!.color }), [wave]);
    same(history.filter({ port: "1" }), [wave]);
    same(history.colorsSeen(), [wave.wave!.color]);
    assert.equal(history.get(1), wave);
    assert.equal(history.get(3), undefined);
    same(history.probedCells(), [{ cell: coord(1, 2), content: "WHITE" }]);
    assert.ok(entrySummary(wave).startsWith("1 -> "));
    same(wave.timestamp, CLOCK());
  });
});

// ----------------------------------------------------------------------- Hypothèses

describe("hypothèses", () => {
  test("l'aperçu reste dans le plateau", () => {
    const hypothesis = new Hypothesis(BASE_GEMS);
    for (let col = 0; col < 10; col += 1) {
      for (let row = 0; row < 8; row += 1) {
        const { piece: ghost, fits } = hypothesis.preview(BLUE, coord(col, row));
        assert.ok(fits && pieceCoords(ghost).every(isInside));
      }
    }
  });

  test("l'aperçu recouvre la case survolée", () => {
    const hypothesis = new Hypothesis(ALL_GEM_KINDS);
    const target = coord(5, 4);
    for (const kind of ALL_GEM_KINDS) {
      for (let flip = 0; flip < 2; flip += 1) {
        for (let turn = 0; turn < 4; turn += 1) {
          const { piece: ghost } = hypothesis.preview(kind, target);
          assert.ok(pieceCells(ghost).has(keyOf(target)));
          hypothesis.rotate(kind);
        }
        hypothesis.flip(kind);
      }
    }
  });

  test("poser, reprendre, chevauchement", () => {
    const hypothesis = new Hypothesis(BASE_GEMS);
    assert.ok(hypothesis.place(piece(BLUE, 0, 0)));
    assert.ok(!hypothesis.place(piece(RED, 0, 1)));
    assert.ok(!hypothesis.place(piece(DIAMOND, 8, 7))); // extension absente
    same(hypothesis.pieceAt(coord(1, 1)), piece(BLUE, 0, 0));
    assert.ok(hypothesis.place(piece(BLUE, 5, 5))); // déplacement
    assert.equal(hypothesis.pieceAt(coord(1, 1)), undefined);
    assert.ok(hypothesis.remove(BLUE) !== undefined);
    same(hypothesis.unplaced(), [...BASE_GEMS]);
  });

  for (const kind of [BLUE, RED, YELLOW, RHOMBUS, DIAMOND, BLACK]) {
    test(`quatre rotations ramènent au départ (${kind})`, () => {
      const hypothesis = new Hypothesis(ALL_GEM_KINDS);
      const start = piece(kind, 3, 3);
      assert.ok(hypothesis.place(start));
      for (let i = 0; i < 4; i += 1) assert.ok(hypothesis.rotate(kind));
      same(hypothesis.piece(kind), start);
    });
  }

  test("rotation refusée si elle chevaucherait une autre gemme", () => {
    const hypothesis = new Hypothesis(BASE_GEMS);
    assert.ok(hypothesis.place(piece(BLUE, 0, 0)));
    assert.ok(hypothesis.place(piece(WHITE, 0, 2)));
    assert.ok(!hypothesis.rotate(BLUE));
    same(hypothesis.piece(BLUE), piece(BLUE, 0, 0));
    same(hypothesis.orientation(BLUE), orientation());
  });

  test("cycle des annotations", () => {
    const hypothesis = new Hypothesis(BASE_GEMS);
    const cell = coord(2, 2);
    const seen: string[] = [];
    for (let i = 0; i < NOTE_MARKS.length; i += 1) {
      hypothesis.cycleNote(cell);
      seen.push(hypothesis.note(cell));
    }
    assert.equal(seen.at(-1), "NONE");
    assert.equal(new Set(seen).size, NOTE_MARKS.length);
    same(hypothesis.notes(), []);
  });
});

// ----------------------------------------------------------------------- Architecture

describe("architecture", () => {
  test("le moteur ne dépend ni de React ni du navigateur", () => {
    const dir = new URL("../src/engine/", import.meta.url);
    for (const file of readdirSync(dir)) {
      const source = readFileSync(new URL(file, dir), "utf8");
      assert.ok(!/from\s+["'](react|react-dom)/.test(source), `${file} importe React`);
      assert.ok(!/\b(document|window|localStorage|navigator)\./.test(source), `${file} touche au DOM`);
    }
  });
});
