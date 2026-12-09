import type { GemKind, Shape } from "../../engine/index.ts";
import { cellPolygon, outlineSegments } from "../geometry.ts";
import { GEM_CSS } from "../theme.ts";

interface GemShapeProps {
  kind: GemKind;
  shape: Shape;
  x: number;
  y: number;
  size: number;
  /** Opacité du remplissage (le contour reste net). */
  opacity?: number;
  /** Couleur du contour ; par défaut sombre, grise pour le corps noir. */
  outline?: string;
  outlineWidth?: number;
}

const points = (polygon: readonly (readonly [number, number])[]): string =>
  polygon.map(([px, py]) => `${px},${py}`).join(" ");

/** Dessin d'une gemme (SVG), avec son contour extérieur et les facettes du diamant. */
export function GemShape({
  kind,
  shape,
  x,
  y,
  size,
  opacity = 1,
  outline,
  outlineWidth = 2,
}: GemShapeProps) {
  const stroke = outline ?? (kind === "black_body" ? "var(--muted)" : "var(--dark)");
  return (
    <g>
      {shape.cells.map((cell) => {
        const polygon = cellPolygon(x + cell.x * size, y + cell.y * size, size, cell.part);
        const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
        const cy = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
        return (
          <g key={`${cell.x},${cell.y}`}>
            <polygon points={points(polygon)} fill={GEM_CSS[kind]} fillOpacity={opacity} />
            {kind === "diamond" &&
              polygon.map(([px, py], i) => (
                <line
                  key={i}
                  x1={cx}
                  y1={cy}
                  x2={px}
                  y2={py}
                  stroke="#fff"
                  strokeOpacity={opacity}
                  strokeWidth={Math.max(1, size / 60)}
                />
              ))}
          </g>
        );
      })}
      {outlineSegments(shape, x, y, size).map(([[x1, y1], [x2, y2]], i) => (
        <line
          key={i}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={stroke}
          strokeWidth={outlineWidth}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}
