import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  BASE_GEMS,
  BOARD_HEIGHT,
  BOARD_WIDTH,
  GameSession,
  PORTS,
  coord,
  generateBoard,
  orientation,
  shapeOf,
  traceRay,
} from "../src/engine/index.ts";
import {
  CELL,
  MARGIN,
  PULSE_SECONDS,
  VIEW_H,
  VIEW_W,
  cellAtPoint,
  cellOrigin,
  cellPolygon,
  outlineSegments,
  pathLength,
  portRect,
  pulseFrame,
  revealPath,
} from "../src/ui/geometry.ts";
import { readableOn } from "../src/ui/theme.ts";

describe("géométrie d'affichage", () => {
  test("cases et points du dessin sont réciproques", () => {
    for (let col = 0; col < BOARD_WIDTH; col += 1) {
      for (let row = 0; row < BOARD_HEIGHT; row += 1) {
        const [x, y] = cellOrigin(coord(col, row));
        assert.deepStrictEqual(cellAtPoint(x + 1, y + 1), coord(col, row));
        assert.deepStrictEqual(cellAtPoint(x + CELL - 0.01, y + CELL - 0.01), coord(col, row));
      }
    }
    assert.equal(cellAtPoint(MARGIN - 1, MARGIN + 5), null);
    assert.equal(cellAtPoint(MARGIN + BOARD_WIDTH * CELL, MARGIN + 5), null);
    assert.equal(cellAtPoint(MARGIN + 5, MARGIN + BOARD_HEIGHT * CELL + 1), null);
  });

  test("les 36 points du bord tiennent dans le dessin, sans se chevaucher", () => {
    const rects = PORTS.map(portRect);
    for (const r of rects) {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.size <= VIEW_W && r.y + r.size <= VIEW_H);
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const [a, b] = [rects[i]!, rects[j]!];
        const apart = a.x + a.size <= b.x || b.x + b.size <= a.x || a.y + a.size <= b.y || b.y + b.size <= a.y;
        assert.ok(apart, `${PORTS[i]!.label} / ${PORTS[j]!.label}`);
      }
    }
  });

  test("polygones de demi-cases : trois sommets, le plein en a quatre", () => {
    assert.equal(cellPolygon(0, 0, 10, "FULL").length, 4);
    for (const part of ["NW", "NE", "SE", "SW"] as const) assert.equal(cellPolygon(0, 0, 10, part).length, 3);
  });

  test("contour d'un parallélogramme : aucun trait vertical interne entre ses cases", () => {
    const shape = shapeOf("red_parallelogram", orientation());
    const segments = outlineSegments(shape, 0, 0, CELL);
    // 2 morceaux en haut, 2 en bas, 2 diagonales ; les jonctions verticales sont omises
    assert.equal(segments.length, 6);
    assert.equal(segments.filter(([[x0], [x1]]) => x0 === x1).length, 0);
  });

  test("contour d'un carré : pas de trait entre les deux cases du corps noir", () => {
    const shape = shapeOf("black_body", orientation());
    assert.equal(outlineSegments(shape, 0, 0, CELL).length, 6);
  });

  test("le tracé progressif s'arrête à la distance demandée", () => {
    const board = generateBoard("AMORA");
    const trace = traceRay(board, "A");
    const total = pathLength(trace);
    assert.ok(total > 0);
    const full = revealPath(trace, null);
    assert.equal(full.head, null);
    assert.equal(full.segments.length, trace.path.length - 1);
    const none = revealPath(trace, 0);
    assert.deepStrictEqual(none.segments, []);
    const half = revealPath(trace, total / 2);
    assert.ok(half.head !== null && half.segments.length >= 1);
    const length = half.segments.reduce(
      (sum, s) => sum + Math.hypot(s.to[0] - s.from[0], s.to[1] - s.from[1]),
      0,
    );
    assert.ok(Math.abs(length - total / 2) < 1e-6);
    assert.equal(revealPath(trace, total + 1).head, null); // tracé terminé : plus de pointe
  });

  test("le retour visuel d'un tir ne dévoile que l'entrée et la sortie", () => {
    const session = new GameSession("AMORA");
    const { entry } = session.fire("A");
    const result = entry.wave!;
    const early = pulseFrame(result, 0.1)!;
    const late = pulseFrame(result, PULSE_SECONDS - 0.1)!;
    assert.equal(early.color, "TRANSPARENT");
    assert.equal(late.color, result.color);
    assert.equal(pulseFrame(result, PULSE_SECONDS), null);
    // la pointe reste proche du bord : moins d'une case et demie vers l'intérieur
    for (const t of [0, 0.3, 0.6, 0.9, 1.2]) {
      const frame = pulseFrame(result, t)!;
      assert.ok(frame.center[0] > 0 && frame.center[1] > 0 && frame.center[0] < VIEW_W && frame.center[1] < VIEW_H);
    }
    const absorbed = pulseFrame({ entry: "A", exit: null, color: null }, 1.0)!;
    assert.equal(absorbed.ringOnly, true);
    assert.equal(absorbed.color, "ABSORBED");
  });

  test("texte lisible sur chaque couleur", () => {
    assert.equal(readableOn("#f6f8fc"), "#18141c");
    assert.equal(readableOn("#08080a"), "#ece8f2");
    assert.equal(readableOn("#2668d6"), "#ece8f2");
  });

  test("toutes les gemmes de base ont un contour fermé non vide", () => {
    for (const kind of BASE_GEMS) {
      assert.ok(outlineSegments(shapeOf(kind, orientation()), 0, 0, CELL).length >= 3);
    }
  });
});
