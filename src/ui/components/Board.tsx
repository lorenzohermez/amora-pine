import { useEffect, useRef } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

import type { GameController, Snapshot } from "../../controller/controller.ts";
import type { Coord } from "../../engine/index.ts";
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  PORTS,
  WAVE_LABELS,
  coordLabel,
  pieceShape,
  shapeOf,
} from "../../engine/index.ts";
import {
  BOARD_H,
  BOARD_W,
  CELL,
  MARGIN,
  PATH_CELLS_PER_SECOND,
  PULSE_SECONDS,
  VIEW_H,
  VIEW_W,
  cellAtPoint,
  cellOrigin,
  outlineSegments,
  pathLength,
  portRect,
  pulseFrame,
  revealPath,
} from "../geometry.ts";
import { useElapsed } from "../hooks.ts";
import { CONTENT_CSS, NOTE_CSS, WAVE_CSS, readableOn } from "../theme.ts";
import { GemShape } from "./Gem.tsx";

// ------------------------------------------------------------------ Couches

function Grid() {
  const lines: string[] = [];
  for (let col = 0; col <= BOARD_WIDTH; col += 1) lines.push(`M${MARGIN + col * CELL} ${MARGIN}v${BOARD_H}`);
  for (let row = 0; row <= BOARD_HEIGHT; row += 1) lines.push(`M${MARGIN} ${MARGIN + row * CELL}h${BOARD_W}`);
  return (
    <>
      <rect className="board-bg" x={MARGIN} y={MARGIN} width={BOARD_W} height={BOARD_H} />
      <path className="grid" d={lines.join("")} />
    </>
  );
}

function PieceOutline({ piece, color, width }: { piece: Snapshot["boardPieces"][number]; color: string; width: number }) {
  const [x, y] = cellOrigin(piece.origin);
  return (
    <g pointerEvents="none">
      {outlineSegments(pieceShape(piece), x, y, CELL).map(([[x1, y1], [x2, y2]], i) => (
        <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={color} strokeWidth={width} strokeLinecap="round" />
      ))}
    </g>
  );
}

function Pieces({ view }: { view: Snapshot }) {
  return (
    <g pointerEvents="none">
      {view.boardPieces.map((piece) => {
        const [x, y] = cellOrigin(piece.origin);
        return (
          <GemShape
            key={piece.kind}
            kind={piece.kind}
            shape={pieceShape(piece)}
            x={x}
            y={y}
            size={CELL}
            opacity={view.isOver ? 1 : 0.88}
            outlineWidth={2.5}
          />
        );
      })}
      {!view.isOver &&
        view.hypothesisPieces
          .filter((piece) => view.flaggedKinds.has(piece.kind))
          .map((piece) => <PieceOutline key={piece.kind} piece={piece} color="var(--danger)" width={4} />)}
      {view.isOver &&
        view.showHypothesis &&
        view.hypothesisPieces.map((piece) => (
          <PieceOutline key={piece.kind} piece={piece} color="var(--accent)" width={3.5} />
        ))}
    </g>
  );
}

function Notes({ view }: { view: Snapshot }) {
  return (
    <g pointerEvents="none">
      {view.notes.map(({ cell, mark }) => {
        const [x, y] = cellOrigin(cell);
        const [cx, cy] = [x + CELL / 2, y + CELL / 2];
        if (mark === "EMPTY") {
          return (
            <path
              key={`${cell.col},${cell.row}`}
              d={`M${cx - 9} ${cy - 9}L${cx + 9} ${cy + 9}M${cx + 9} ${cy - 9}L${cx - 9} ${cy + 9}`}
              stroke="var(--muted)"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
          );
        }
        if (mark === "MAYBE") {
          return (
            <g key={`${cell.col},${cell.row}`}>
              <circle cx={cx} cy={cy} r="13" fill="var(--dark)" />
              <text x={cx} y={cy + 1} className="note-q" textAnchor="middle" dominantBaseline="central">
                ?
              </text>
            </g>
          );
        }
        if (mark === "NONE") return null;
        return (
          <g key={`${cell.col},${cell.row}`}>
            <circle cx={cx} cy={cy} r="13" fill="var(--dark)" />
            <circle cx={cx} cy={cy} r="8.5" fill="none" stroke={NOTE_CSS[mark]} strokeWidth="5" />
          </g>
        );
      })}
    </g>
  );
}

function Probes({ view }: { view: Snapshot }) {
  const highlighted = view.highlighted?.cell?.cell;
  return (
    <g pointerEvents="none">
      {view.probes.map(({ cell, content }) => {
        const [x, y] = cellOrigin(cell);
        return (
          <g key={`${cell.col},${cell.row}`} role="img" aria-label={`${coordLabel(cell)} sondée`}>
            <rect x={x + 2} y={y + 2} width="20" height="20" rx="4" fill="var(--dark)" />
            {content === "EMPTY" ? (
              <path d={`M${x + 7} ${y + 7}L${x + 17} ${y + 17}M${x + 7} ${y + 17}L${x + 17} ${y + 7}`} stroke="var(--text)" strokeWidth="2.5" />
            ) : (
              <rect
                x={x + 4}
                y={y + 4}
                width="16"
                height="16"
                rx="3"
                fill={CONTENT_CSS[content]}
                stroke={content === "ABSORBED" ? "var(--danger)" : "none"}
                strokeWidth="2"
              />
            )}
          </g>
        );
      })}
      {highlighted !== undefined && (
        <rect
          className="probe-focus"
          x={cellOrigin(highlighted)[0] + 2}
          y={cellOrigin(highlighted)[1] + 2}
          width={CELL - 4}
          height={CELL - 4}
        />
      )}
    </g>
  );
}

function Ghost({ view }: { view: Snapshot }) {
  const { ghost, hover, hoveredPiece, tool } = view;
  if (view.isOver || view.form !== null) return null;
  if (hover !== null && tool !== "PLACE") {
    const [x, y] = cellOrigin(hover);
    return (
      <rect
        className={tool === "PROBE" ? "hover-probe" : "hover-note"}
        x={x + 1.5}
        y={y + 1.5}
        width={CELL - 3}
        height={CELL - 3}
        pointerEvents="none"
      />
    );
  }
  if (hoveredPiece !== null) return <PieceOutline piece={hoveredPiece} color="var(--accent)" width={4} />;
  if (ghost === null) return null;
  const [x, y] = cellOrigin(ghost.piece.origin);
  return (
    <g pointerEvents="none">
      <GemShape
        kind={ghost.piece.kind}
        shape={pieceShape(ghost.piece)}
        x={x}
        y={y}
        size={CELL}
        opacity={0.45}
        outline={ghost.fits ? "var(--success)" : "var(--danger)"}
        outlineWidth={3.5}
      />
    </g>
  );
}

function PathLayer({
  trace,
  reach,
  width,
}: {
  trace: NonNullable<Snapshot["trace"]>;
  reach: number | null;
  width: number;
}) {
  const { segments, head } = revealPath(trace, reach);
  const end = trace.path[trace.path.length - 1]!;
  const showAbsorbed = trace.result.exit === null && head === null && segments.length > 0;
  return (
    <g pointerEvents="none" strokeLinecap="round">
      {segments.map((s, i) => {
        const color = WAVE_CSS[s.color];
        const edge = readableOn(color);
        return (
          <g key={i}>
            <line x1={s.from[0]} y1={s.from[1]} x2={s.to[0]} y2={s.to[1]} stroke={edge} strokeWidth={width + 4} />
            <line x1={s.from[0]} y1={s.from[1]} x2={s.to[0]} y2={s.to[1]} stroke={color} strokeWidth={width} />
          </g>
        );
      })}
      {head !== null && <circle cx={head[0]} cy={head[1]} r="7" fill="var(--accent)" />}
      {showAbsorbed && (
        <g transform={`translate(${MARGIN + end.x * CELL} ${MARGIN + end.y * CELL})`}>
          <circle r="10" fill={WAVE_CSS.BLACK} />
          <path d="M-5 -5L5 5M-5 5L5 -5" stroke="var(--danger)" strokeWidth="3" />
        </g>
      )}
    </g>
  );
}

function Pulse({ view, elapsed }: { view: Snapshot; elapsed: number }) {
  if (view.pulse === null) return null;
  const frame = pulseFrame(view.pulse, elapsed);
  if (frame === null) return null;
  const color = frame.color === "ABSORBED" ? "var(--danger)" : WAVE_CSS[frame.color];
  return (
    <g pointerEvents="none">
      <circle
        cx={frame.center[0]}
        cy={frame.center[1]}
        r={frame.radius}
        fill="none"
        stroke={color}
        strokeWidth={frame.ringOnly ? 5 : 4}
        strokeOpacity={frame.opacity}
      />
      {!frame.ringOnly && (
        <>
          <circle cx={frame.center[0]} cy={frame.center[1]} r="11" fill="var(--dark)" />
          <circle cx={frame.center[0]} cy={frame.center[1]} r="8" fill={color} />
        </>
      )}
    </g>
  );
}

// ------------------------------------------------------------------ Points du bord

function Ports({ view, controller }: { view: Snapshot; controller: GameController }) {
  return (
    <g>
      {PORTS.map((port, index) => {
        const info = view.ports[index]!;
        const r = portRect(port);
        const known = info.turn !== null;
        let fill: string | undefined;
        if (known && info.absorbed) fill = WAVE_CSS.BLACK;
        else if (info.color !== null && info.color !== "TRANSPARENT") fill = WAVE_CSS[info.color];
        const textColor = readableOn(fill ?? "#3e384e");
        const press = (): void => controller.onPort(port.label);
        const description = known
          ? info.absorbed
            ? "signal absorbé"
            : `réponse ${WAVE_LABELS[info.color ?? "TRANSPARENT"]}`
          : "inconnu";
        return (
          <g
            key={port.label}
            className="port"
            role="button"
            tabIndex={0}
            aria-label={`Point ${port.label}, ${description}`}
            onClick={press}
            onKeyDown={(e: KeyboardEvent<SVGGElement>) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                e.stopPropagation();
                press();
              }
            }}
          >
            {/* Zone de toucher élargie à toute la largeur d'une case (utile sur petit écran). */}
            <rect
              className="port-hit"
              x={r.x - (CELL - r.size) / 2}
              y={r.y - (CELL - r.size) / 2}
              width={CELL}
              height={CELL}
              fill="transparent"
            />
            {info.role !== null && (
              <rect
                x={r.x - 4}
                y={r.y - 4}
                width={r.size + 8}
                height={r.size + 8}
                rx="12"
                fill="none"
                stroke={info.role === "entry" ? "var(--accent)" : "var(--exit)"}
                strokeWidth="4"
              />
            )}
            <rect
              className="port-bg"
              x={r.x}
              y={r.y}
              width={r.size}
              height={r.size}
              rx="9"
              style={fill === undefined ? undefined : { fill }}
              stroke={known ? (info.absorbed ? "var(--danger)" : "var(--text)") : "none"}
              strokeWidth="2.5"
            />
            <text x={r.x + r.size / 2} y={r.y + r.size / 2 + 3} className="port-label" fill={textColor}>
              {port.label}
            </text>
            {info.turn !== null && (
              <text x={r.x + 6} y={r.y + 15} className="port-turn" fill={textColor}>
                {info.turn}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

// ------------------------------------------------------------------ Plateau

interface BoardProps {
  view: Snapshot;
  controller: GameController;
  /** Mise en page deux colonnes : la molette peut alors pivoter la gemme sans bloquer le défilement. */
  wide: boolean;
}

export function Board({ view, controller, wide }: BoardProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const pointerType = useRef<string>("mouse");

  const pathSeconds = view.trace === null ? 0 : pathLength(view.trace) / (PATH_CELLS_PER_SECOND * CELL) + 0.2;
  const elapsed = useElapsed(view.animationId, Math.max(PULSE_SECONDS, pathSeconds));

  const cellFrom = (clientX: number, clientY: number): Coord | null => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (svg === null || svg === undefined || matrix === null || matrix === undefined) return null;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    return cellAtPoint(point.x, point.y);
  };

  // La molette pivote la gemme survolée (écouteur natif : React ne permet pas d'annuler le défilement).
  const wheelState = useRef({ wide, canRotate: false });
  wheelState.current = { wide, canRotate: view.tool === "PLACE" && view.hover !== null && !view.isOver };
  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return undefined;
    const onWheel = (e: WheelEvent): void => {
      const { wide: isWide, canRotate } = wheelState.current;
      if (!isWide || !canRotate || e.deltaY === 0) return;
      e.preventDefault();
      controller.rotate();
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [controller]);

  const onMove = (e: PointerEvent<SVGRectElement>): void => {
    pointerType.current = e.pointerType;
    if (e.pointerType === "mouse") controller.setHover(cellFrom(e.clientX, e.clientY));
  };
  const onClick = (e: MouseEvent<SVGRectElement>): void => {
    const cell = cellFrom(e.clientX, e.clientY);
    if (cell === null) return;
    controller.boardClick(cell, "primary");
    // Au doigt, rien ne « survole » le plateau une fois le geste terminé.
    if (pointerType.current !== "mouse") controller.setHover(null);
  };
  const onContextMenu = (e: MouseEvent<SVGRectElement>): void => {
    e.preventDefault(); // clic droit, ou appui long sur Android
    const cell = cellFrom(e.clientX, e.clientY);
    if (cell === null) return;
    controller.boardClick(cell, "secondary");
    if (pointerType.current !== "mouse") controller.setHover(null);
  };

  const reach = view.trace === null || elapsed >= Math.max(PULSE_SECONDS, pathSeconds) ? null : elapsed * PATH_CELLS_PER_SECOND * CELL;

  return (
    <svg
      ref={svgRef}
      className="board"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      role="group"
      aria-label="Plateau de jeu : 10 colonnes, 8 lignes, 36 points du bord"
    >
      <Grid />
      <Pieces view={view} />
      <Notes view={view} />
      <Probes view={view} />
      {view.isOver &&
        view.allTraces.map((trace, i) => <PathLayer key={`${trace.result.entry}-${i}`} trace={trace} reach={null} width={3} />)}
      {view.trace !== null && <PathLayer key={view.animationId} trace={view.trace} reach={reach} width={5} />}
      <Ghost view={view} />
      <Pulse view={view} elapsed={elapsed} />
      <Ports view={view} controller={controller} />
      <rect
        className={`hit hit-${view.tool.toLowerCase()}`}
        data-testid="board-hit"
        x={MARGIN}
        y={MARGIN}
        width={BOARD_W}
        height={BOARD_H}
        onPointerMove={onMove}
        onPointerDown={(e: PointerEvent<SVGRectElement>) => {
          pointerType.current = e.pointerType;
        }}
        onPointerLeave={() => controller.setHover(null)}
        onClick={onClick}
        onContextMenu={onContextMenu}
      />
    </svg>
  );
}

/** Aperçu d'une gemme dans l'inventaire (même dessin que sur le plateau, mise à l'échelle). */
export function GemPreview({ kind, shape: shapeInfo }: { kind: Snapshot["inventory"][number]["kind"]; shape: ReturnType<typeof shapeOf> }) {
  const [viewW, viewH] = [4.6, 2.8];
  const scale = Math.min(1, (viewH - 0.4) / shapeInfo.height, (viewW - 0.4) / shapeInfo.width);
  const [w, h] = [shapeInfo.width * scale, shapeInfo.height * scale];
  return (
    <svg className="gem-preview" viewBox={`0 0 ${viewW} ${viewH}`} aria-hidden="true">
      <GemShape
        kind={kind}
        shape={shapeInfo}
        x={(viewW - w) / 2}
        y={(viewH - h) / 2}
        size={scale}
        outlineWidth={0.07 * scale}
      />
    </svg>
  );
}
