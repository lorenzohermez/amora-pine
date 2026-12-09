/** Tests du contrôleur d'interface : toute la logique de l'écran, sans React ni navigateur. */

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { GameController, WELCOME } from "../src/controller/controller.ts";
import type { ControllerDeps, Snapshot } from "../src/controller/controller.ts";
import type { Coord, Piece } from "../src/engine/index.ts";
import {
  PORTS,
  coord,
  gameOptions,
  generateBoard,
  orientation,
  piece,
  pieceCoords,
  sameOrientation,
} from "../src/engine/index.ts";

const FIXED_CLOCK = (): Date => new Date(Date.UTC(2026, 0, 1, 12, 0));

function setup(
  seed = "AMORA",
  options = gameOptions(),
  overrides: Partial<ControllerDeps> = {},
): { controller: GameController; view: () => Snapshot; copied: string[] } {
  const copied: string[] = [];
  const controller = new GameController(seed, options, {
    randomSeed: () => "ALEA42",
    copyText: (text) => {
      copied.push(text);
      return Promise.resolve(true);
    },
    clock: FIXED_CLOCK,
    ...overrides,
  });
  return { controller, view: controller.getSnapshot, copied };
}

/** Place une gemme à l'endroit exact voulu, uniquement avec les actions du joueur. */
function placeLikeAPlayer(controller: GameController, target: Piece): void {
  controller.selectGem(target.kind);
  controller.setHover(null);
  for (let guard = 0; guard < 8; guard += 1) {
    const current = controller.getSnapshot().inventory.find((i) => i.kind === target.kind)!.orientation;
    if (sameOrientation(current, target.orientation)) break;
    if (current.mirrored !== target.orientation.mirrored) controller.flip();
    else controller.rotate();
  }
  for (const cell of pieceCoords(target)) {
    controller.setHover(cell);
    const ghost = controller.getSnapshot().ghost;
    if (ghost !== null && ghost.fits && JSON.stringify(ghost.piece) === JSON.stringify(target)) {
      controller.boardClick(cell, "primary");
      return;
    }
  }
  throw new Error(`Impossible de placer ${target.kind}`);
}

function fillSolution(controller: GameController, seed = "AMORA", options = gameOptions()): void {
  for (const target of generateBoard(seed, options).pieces) placeLikeAPlayer(controller, target);
}

describe("démarrage", () => {
  test("état initial", () => {
    const { view } = setup();
    const s = view();
    assert.equal(s.status, "PLAYING");
    assert.equal(s.turn, 1);
    assert.equal(s.attemptsLeft, 2);
    assert.equal(s.gameCode, "AMORA");
    assert.equal(s.tool, "PLACE");
    assert.equal(s.selected, "blue_triangle");
    assert.equal(s.message.text, WELCOME);
    assert.equal(s.ports.length, 36);
    assert.equal(s.inventory.length, 5);
    assert.deepStrictEqual(s.boardPieces, []);
  });

  test("l'instantané reste identique tant que rien ne change, puis se renouvelle", () => {
    const { controller } = setup();
    const first = controller.getSnapshot();
    assert.equal(controller.getSnapshot(), first);
    let calls = 0;
    const stop = controller.subscribe(() => (calls += 1));
    controller.setTool("PROBE");
    assert.equal(calls, 1);
    assert.notEqual(controller.getSnapshot(), first);
    controller.setHover(coord(1, 1));
    controller.setHover(coord(1, 1)); // inchangé : pas de notification
    assert.equal(calls, 2);
    stop();
    controller.setTool("PLACE");
    assert.equal(calls, 2);
  });
});

describe("ondes", () => {
  test("un tir crée un tour, met l'entrée en évidence et lance l'animation", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    const s = view();
    assert.equal(s.entries.length, 1);
    assert.equal(s.highlightTurn, 1);
    assert.ok(s.pulse !== null && s.pulse.entry === "A");
    assert.match(s.message.text, /^Tour 1 - A -> /);
    assert.equal(s.turn, 2);
    assert.equal(s.ports.find((p) => p.label === "A")!.role, "entry");
    assert.equal(s.ports.find((p) => p.label === "A")!.turn, 1);
    const exit = s.highlighted!.wave!.exit!;
    assert.equal(s.ports.find((p) => p.label === exit)!.role, "exit");
  });

  test("redemander une réponse connue est gratuit, même depuis la sortie", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    const exit = view().highlighted!.wave!.exit!;
    controller.onPort("A");
    controller.onPort(exit);
    assert.equal(view().entries.length, 1);
    assert.match(view().message.text, /^Déjà connu \(tour 1, gratuit\)/);
  });

  test("la mine reste secrète pendant la partie", () => {
    const { controller, view } = setup();
    const secret = JSON.stringify(generateBoard("AMORA").pieces);
    for (const port of PORTS.slice(0, 12)) controller.onPort(port.label);
    controller.boardClick(coord(0, 0), "primary");
    const s = view();
    assert.equal(s.trace, null);
    assert.deepStrictEqual(s.allTraces, []);
    assert.ok(!JSON.stringify(s).includes(secret));
    assert.deepStrictEqual(Object.keys(s.pulse ?? {}).sort(), ["color", "entry", "exit"]);
  });
});

describe("outils et plateau", () => {
  test("sonder une case donne un tour, et une case déjà sondée est gratuite", () => {
    const { controller, view } = setup();
    controller.setTool("PROBE");
    controller.boardClick(coord(3, 4), "primary");
    assert.equal(view().entries.length, 1);
    assert.equal(view().probes.length, 1);
    assert.match(view().message.text, /^Tour 1 - E4 : /);
    controller.boardClick(coord(3, 4), "primary");
    assert.equal(view().entries.length, 1);
    assert.match(view().message.text, /^Déjà connu/);
    controller.boardClick(coord(4, 4), "secondary"); // le clic droit ne sonde pas
    assert.equal(view().entries.length, 1);
  });

  test("annoter une case : cycle puis effacement", () => {
    const { controller, view } = setup();
    controller.setTool("NOTE");
    controller.boardClick(coord(2, 2), "primary");
    assert.equal(view().notes[0]!.mark, "EMPTY");
    controller.boardClick(coord(2, 2), "primary");
    assert.equal(view().notes[0]!.mark, "MAYBE");
    controller.boardClick(coord(2, 2), "secondary");
    assert.deepStrictEqual(view().notes, []);
  });

  test("poser une gemme avance la sélection ; la reprendre la remet en main", () => {
    const { controller, view } = setup();
    controller.boardClick(coord(1, 1), "primary");
    assert.equal(view().placedCount, 1);
    assert.equal(view().selected, "white_triangle");
    assert.equal(view().boardPieces.length, 1);
    controller.boardClick(coord(1, 1), "primary"); // reprendre la gemme posée
    assert.equal(view().placedCount, 0);
    assert.equal(view().selected, "blue_triangle");
    assert.match(view().message.text, /en main/);
  });

  test("clic droit : retire la gemme visée, sinon pivote", () => {
    const { controller, view } = setup();
    controller.boardClick(coord(1, 1), "primary");
    controller.boardClick(coord(1, 1), "secondary");
    assert.equal(view().placedCount, 0);
    assert.match(view().message.text, /retiré/);
    controller.selectGem("red_parallelogram");
    const before = view().inventory[2]!.orientation;
    controller.boardClick(coord(7, 7), "secondary"); // case vide : rotation de la gemme choisie
    assert.equal(view().inventory[2]!.orientation.quarterTurns, (before.quarterTurns + 1) % 4);
  });

  test("poser sur une autre gemme est refusé avec un message", () => {
    const { controller, view } = setup();
    placeLikeAPlayer(controller, piece("blue_triangle", 0, 0));
    controller.selectGem("white_rhombus");
    controller.setHover(coord(0, 0)); // case vide du triangle, mais le losange recouvrirait la gemme
    assert.equal(view().ghost?.fits, false);
    controller.boardClick(coord(0, 0), "primary");
    assert.equal(view().message.tone, "danger");
    assert.match(view().message.text, /^Impossible ici/);
    assert.equal(view().boardPieces.length, 1);
    assert.equal(view().selected, "white_rhombus");
  });

  test("la gemme survolée est celle qui pivote ; sans survol, la gemme choisie", () => {
    const { controller, view } = setup();
    controller.boardClick(coord(1, 1), "primary"); // bleu posé, blanc choisi
    controller.setHover(coord(1, 1));
    controller.rotate();
    assert.equal(view().inventory[0]!.orientation.quarterTurns, 1);
    assert.equal(view().inventory[1]!.orientation.quarterTurns, 0);
    controller.setHover(null);
    controller.rotate();
    assert.equal(view().inventory[1]!.orientation.quarterTurns, 1);
  });

  test("rotation refusée quand il n'y a pas la place", () => {
    const { controller, view } = setup();
    placeLikeAPlayer(controller, piece("blue_triangle", 0, 0));
    placeLikeAPlayer(controller, piece("white_triangle", 0, 2));
    controller.setHover(coord(1, 1)); // survol du triangle bleu
    controller.rotate();
    assert.match(view().message.text, /^Rotation impossible/);
    assert.equal(view().message.tone, "danger");
    assert.equal(view().inventory[0]!.orientation.quarterTurns, 0);
    assert.deepStrictEqual(view().boardPieces[0], piece("blue_triangle", 0, 0));
  });

  test("Tout effacer demande confirmation puis vide la feuille", () => {
    const { controller, view } = setup();
    controller.boardClick(coord(1, 1), "primary");
    controller.setTool("NOTE");
    controller.boardClick(coord(5, 5), "primary");
    controller.askClear();
    assert.equal(view().confirmation?.kind, "clear");
    controller.cancel();
    assert.equal(view().placedCount, 1);
    controller.askClear();
    controller.confirm();
    assert.equal(view().placedCount, 0);
    assert.deepStrictEqual(view().notes, []);
    assert.equal(view().selected, "blue_triangle");
  });
});

describe("validation et fin de partie", () => {
  test("une proposition irrégulière est refusée sans confirmation", () => {
    const { controller, view } = setup();
    controller.askSubmit();
    assert.equal(view().confirmation, null);
    assert.equal(view().message.tone, "danger");
    assert.match(view().message.text, /^Proposition irrégulière - /);
    assert.match(view().message.text, /\(\+4 autre\(s\)\)$/);
    assert.equal(view().attemptsLeft, 2);
  });

  test("une proposition correcte gagne et révèle la mine", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    fillSolution(controller);
    assert.equal(view().issues.length, 0);
    controller.askSubmit();
    assert.equal(view().confirmation?.kind, "submit");
    controller.confirm();
    const s = view();
    assert.equal(s.status, "WON");
    assert.equal(s.message.tone, "success");
    assert.match(s.message.text, /^Bravo ! Mine résolue en 2 tours\./);
    assert.deepStrictEqual(s.boardPieces, generateBoard("AMORA").pieces);
    assert.equal(s.selected, null);
    assert.equal(s.confirmation, null);
    // la partie est finie : les actions de jeu n'ont plus d'effet
    controller.boardClick(coord(0, 0), "primary");
    controller.setTool("PROBE");
    assert.equal(view().tool, "PLACE");
    assert.equal(view().entries.length, 2);
  });

  test("deux propositions fausses font perdre la partie", () => {
    const { controller, view } = setup("AMORA");
    fillSolution(controller, "AUTRE");
    controller.askSubmit();
    controller.confirm();
    assert.equal(view().status, "PLAYING");
    assert.equal(view().attemptsLeft, 1);
    assert.match(view().message.text, /Propositions restantes : 1\./);
    controller.askSubmit();
    controller.confirm();
    assert.equal(view().status, "LOST");
    assert.match(view().message.text, /partie perdue/);
    assert.deepStrictEqual(view().boardPieces, generateBoard("AMORA").pieces);
  });

  test("abandonner révèle la solution ; cliquer un bord montre le trajet complet", () => {
    const { controller, view } = setup();
    controller.askGiveUp();
    assert.equal(view().confirmation?.kind, "give_up");
    controller.confirm();
    assert.equal(view().status, "LOST");
    controller.onPort("A");
    const trace = view().trace;
    assert.ok(trace !== null && trace.path.length >= 2);
    assert.match(view().message.text, /^Trajet A -> |^Trajet depuis A/);
    assert.ok(view().animationId > 0);
    assert.equal(view().highlightTurn, null);
    assert.equal(view().entries.length, 0); // aucun tour consommé après la fin
  });

  test("tous les trajets et l'hypothèse sont des options d'affichage de fin de partie", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    controller.onPort("5");
    controller.askGiveUp();
    controller.confirm();
    assert.deepStrictEqual(view().allTraces, []);
    controller.toggleAllPaths();
    assert.equal(view().allTraces.length, 2);
    controller.toggleHypothesis();
    assert.equal(view().showHypothesis, false);
  });
});

describe("historique", () => {
  test("filtres, couleur et parcours au clavier", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    controller.setTool("PROBE");
    controller.boardClick(coord(1, 2), "primary");
    controller.onPort("3");
    assert.deepStrictEqual(view().entries.map((e) => e.turn), [3, 2, 1]);

    controller.setFilter("CELL");
    assert.deepStrictEqual(view().entries.map((e) => e.turn), [2]);
    controller.setFilter("WAVE");
    assert.deepStrictEqual(view().entries.map((e) => e.turn), [3, 1]);

    controller.setFilter(null);
    controller.cycleColorFilter();
    assert.ok(view().filterColor !== null);
    assert.ok(view().entries.every((e) => e.wave !== undefined));
    assert.equal(view().filterKind, null);
    for (let i = 0; i < 20 && view().filterColor !== null; i += 1) controller.cycleColorFilter();
    assert.equal(view().filterColor, null); // le cycle repasse par « toutes »

    controller.setFilter(null);
    assert.equal(view().highlightTurn, 3); // le dernier tir reste en évidence
    controller.browseHistory(1);
    assert.equal(view().highlightTurn, 2);
    controller.browseHistory(1);
    controller.browseHistory(1); // butée
    assert.equal(view().highlightTurn, 1);
    controller.browseHistory(-1);
    assert.equal(view().highlightTurn, 2);
    controller.deselect();
    controller.browseHistory(1); // rien de sélectionné : on repart du plus récent
    assert.equal(view().highlightTurn, 3);
  });

  test("cliquer une ligne la met en évidence, cliquer encore la désélectionne", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    controller.onPort("5");
    controller.pickEntry(1);
    assert.equal(view().highlightTurn, 1);
    assert.match(view().message.text, /^Déjà connu \(tour 1/);
    controller.pickEntry(1);
    assert.equal(view().highlightTurn, null);
    controller.pickEntry(99); // tour inexistant : sans effet
    assert.equal(view().highlightTurn, null);
  });
});

describe("nouvelles parties et seeds", () => {
  test("Rejouer : sans confirmation tant qu'aucun tour n'a été joué", () => {
    const { controller, view } = setup();
    controller.replay();
    assert.equal(view().confirmation, null);
    controller.onPort("A");
    controller.replay();
    assert.equal(view().confirmation?.kind, "replay");
    controller.confirm();
    assert.equal(view().entries.length, 0);
    assert.equal(view().seed, "AMORA");
  });

  test("Aléatoire : confirmation, puis seed fournie par le service", () => {
    const { controller, view } = setup("AMORA", gameOptions({ diamond: true }));
    controller.onPort("A");
    controller.newRandom();
    assert.equal(view().confirmation?.kind, "new_random");
    controller.cancel();
    assert.equal(view().seed, "AMORA");
    controller.newRandom();
    controller.confirm();
    assert.equal(view().seed, "ALEA42");
    assert.equal(view().options.diamond, true); // les extensions sont conservées
  });

  test("après la fin de partie, rejouer n'a plus besoin de confirmation", () => {
    const { controller, view } = setup();
    controller.onPort("A");
    controller.askGiveUp();
    controller.confirm();
    controller.newRandom();
    assert.equal(view().seed, "ALEA42");
  });

  test("formulaire : code reçu d'un ami avec extension", () => {
    const { controller, view } = setup();
    controller.openForm();
    assert.deepStrictEqual(
      { text: view().form!.text, duel: view().form!.duel },
      { text: "", duel: false },
    );
    controller.setFormText("  défi#d ​");
    assert.equal(view().form!.text, "  défi#d ");
    assert.equal(view().form!.forcedByCode, true);
    assert.equal(view().form!.effectiveDiamond, true);
    controller.toggleFormOption("duel");
    controller.submitForm();
    assert.equal(view().form, null);
    assert.equal(view().gameCode, "DÉFI#D");
    assert.equal(view().options.maxAttempts, 1);
    assert.equal(view().attemptsLeft, 1);
  });

  test("formulaire : cases à cocher et champ vide = seed aléatoire", () => {
    const { controller, view } = setup();
    controller.openForm();
    controller.toggleFormOption("blackBody");
    controller.submitForm();
    assert.equal(view().gameCode, "ALEA42#N");
    assert.equal(view().inventory.length, 6);
  });

  test("formulaire : code invalide, collage, limites", () => {
    const { controller, view } = setup();
    controller.openForm();
    controller.setFormText("#D");
    controller.submitForm();
    assert.ok(view().form !== null && view().form!.error.length > 0);
    controller.pasteIntoForm("");
    assert.match(view().form!.error, /Presse-papiers vide/);
    controller.pasteIntoForm("  K7Q2MX \n deuxième ligne");
    assert.equal(view().form!.text, "K7Q2MX");
    assert.equal(view().form!.error, "");
    controller.setFormText("x".repeat(100));
    assert.equal(view().form!.text.length, 35);
    controller.closeForm();
    assert.equal(view().form, null);
  });

  test("copier le code et le lien", async () => {
    const { controller, view, copied } = setup("K7Q2MX", gameOptions({ diamond: true }));
    await controller.copyCode();
    await controller.copyLink("https://exemple.test/?seed=K7Q2MX%23D");
    assert.deepStrictEqual(copied, ["K7Q2MX#D", "https://exemple.test/?seed=K7Q2MX%23D"]);
    assert.equal(view().message.tone, "success");

    const refused = setup("K7Q2MX", gameOptions(), { copyText: () => Promise.resolve(false) });
    await refused.controller.copyCode();
    assert.equal(refused.view().message.tone, "danger");
    assert.match(refused.view().message.text, /Code à noter : K7Q2MX/);
  });
});

describe("clavier", () => {
  test("raccourcis de jeu", () => {
    const { controller, view } = setup();
    assert.equal(controller.handleKey("s"), true);
    assert.equal(view().tool, "PROBE");
    controller.handleKey("N");
    assert.equal(view().tool, "NOTE");
    controller.handleKey("g");
    assert.equal(view().tool, "PLACE");
    controller.handleKey("r");
    assert.equal(view().inventory[0]!.orientation.quarterTurns, 1);
    controller.handleKey("f");
    assert.equal(view().inventory[0]!.orientation.mirrored, true);
    controller.onPort("A");
    assert.equal(controller.handleKey("ArrowUp"), true);
    assert.equal(view().highlightTurn, 1);
    controller.handleKey("Escape");
    assert.equal(view().highlightTurn, null);
    assert.equal(view().selected, null);
    assert.equal(controller.handleKey("z"), false);
  });

  test("les combinaisons avec Ctrl, Cmd ou Alt ne sont pas détournées", () => {
    const { controller, view } = setup();
    assert.equal(controller.handleKey("r", { ctrl: true }), false);
    assert.equal(controller.handleKey("r", { meta: true }), false);
    assert.equal(controller.handleKey("s", { alt: true }), false);
    assert.equal(view().tool, "PLACE");
    assert.equal(view().inventory[0]!.orientation.quarterTurns, 0);
  });

  test("Suppr retire la gemme survolée", () => {
    const { controller, view } = setup();
    controller.boardClick(coord(1, 1), "primary");
    controller.setHover(coord(1, 1));
    controller.handleKey("Delete");
    assert.equal(view().placedCount, 0);
    assert.equal(view().selected, "blue_triangle");
  });

  test("fenêtres : aide, confirmation et formulaire captent le clavier", () => {
    const { controller, view } = setup();
    controller.handleKey("h");
    assert.equal(view().helpOpen, true);
    assert.equal(controller.handleKey("s"), false); // pas de raccourci derrière une fenêtre
    assert.equal(view().tool, "PLACE");
    controller.onPort("A"); // clic ignoré derrière la fenêtre
    assert.equal(view().entries.length, 0);
    controller.handleKey("Escape");
    assert.equal(view().helpOpen, false);

    controller.askClear();
    controller.handleKey("Escape");
    assert.equal(view().confirmation, null);
    controller.askClear();
    controller.handleKey("Enter");
    assert.equal(view().confirmation, null);

    controller.openForm();
    controller.setFormText("abc");
    controller.handleKey("Enter");
    assert.equal(view().seed, "ABC");
    controller.openForm();
    controller.handleKey("Escape");
    assert.equal(view().form, null);

    controller.openHelp();
    controller.closeModal();
    assert.equal(view().helpOpen, false);
  });
});

describe("robustesse", () => {
  test("20 000 actions aléatoires sans erreur et sans fuite de la mine", () => {
    let state = 12345;
    const next = (n: number): number => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return (state >>> 8) % n;
    };
    const cell = (): Coord => coord(next(12) - 1, next(10) - 1);
    const keys = ["r", "f", "g", "s", "n", "h", "ArrowUp", "ArrowDown", "Delete", "Escape", "Enter", "x"];

    for (const [seed, options] of [
      ["FUZZ1", gameOptions()],
      ["FUZZ2", gameOptions({ diamond: true, blackBody: true, maxAttempts: 1 })],
    ] as const) {
      const { controller, view } = setup(seed, options);
      let secret = JSON.stringify(generateBoard(seed, options).pieces);
      for (let i = 0; i < 10_000; i += 1) {
        switch (next(22)) {
          case 0: case 1: case 2: controller.onPort(PORTS[next(36)]!.label); break;
          case 3: case 4: case 5: case 6: controller.boardClick(cell(), next(2) ? "primary" : "secondary"); break;
          case 7: case 8: controller.setHover(next(5) ? cell() : null); break;
          case 9: controller.selectGem(view().inventory[next(view().inventory.length)]!.kind); break;
          case 10: controller.setTool((["PLACE", "PROBE", "NOTE"] as const)[next(3)]!); break;
          case 11: controller.askSubmit(); break;
          case 12: if (next(4) === 0) controller.askGiveUp(); break;
          case 13: controller.confirm(); break;
          case 14: controller.cancel(); break;
          case 15: controller.setFilter((["WAVE", "CELL", "PROPOSAL", null] as const)[next(4)]!); break;
          case 16: controller.cycleColorFilter(); break;
          case 17: controller.pickEntry(next(30)); break;
          case 18: if (next(3) === 0) controller.openForm(); controller.setFormText(["", "#D", "ab#n", "zz"][next(4)]!); break;
          case 19: controller.submitForm(); secret = JSON.stringify(generateBoard(view().seed, view().options).pieces); break;
          case 20: controller.toggleAllPaths(); break;
          default: controller.handleKey(keys[next(keys.length)]!); break;
        }
        const s = view();
        assert.ok(s.placedCount === s.hypothesisPieces.length);
        assert.ok(s.attemptsLeft >= 0 && s.attemptsLeft <= s.options.maxAttempts);
        assert.ok(s.entries.length <= s.totalEntries);
        if (!s.isOver) {
          assert.equal(s.trace, null);
          assert.deepStrictEqual(s.allTraces, []);
          const shown = JSON.stringify(s);
          if (secret !== JSON.stringify(s.hypothesisPieces)) assert.ok(!shown.includes(secret));
        } else {
          assert.equal(s.status === "WON" || s.status === "LOST", true);
          assert.deepStrictEqual(s.boardPieces, generateBoard(s.seed, s.options).pieces);
        }
      }
    }
  });

  test("les orientations demandées sont bien atteintes (aide du test)", () => {
    assert.ok(sameOrientation(orientation(5, false), orientation(1, false)));
  });
});
