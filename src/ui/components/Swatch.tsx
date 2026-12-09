import type { WaveColor } from "../../engine/index.ts";
import { WAVE_LABELS } from "../../engine/index.ts";
import { WAVE_CSS } from "../theme.ts";

/** Pastille de couleur ; `null` désigne un signal absorbé. */
export function Swatch({ color, size = 18 }: { color: WaveColor | null; size?: number }) {
  const label = color === null ? "Signal absorbé" : WAVE_LABELS[color];
  return (
    <svg className="swatch" width={size} height={size} viewBox="0 0 20 20" role="img" aria-label={label}>
      {color === null ? (
        <>
          <circle cx="10" cy="10" r="9" fill={WAVE_CSS.BLACK} />
          <path d="M6 6 L14 14 M6 14 L14 6" stroke="var(--danger)" strokeWidth="2.6" strokeLinecap="round" />
        </>
      ) : color === "TRANSPARENT" ? (
        <circle cx="10" cy="10" r="8" fill="none" stroke={WAVE_CSS.TRANSPARENT} strokeWidth="2" />
      ) : (
        <circle cx="10" cy="10" r="9" fill={WAVE_CSS[color]} stroke="var(--muted)" strokeWidth="1" />
      )}
    </svg>
  );
}
