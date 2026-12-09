/** Historique des questions posées pendant une partie. */

import type { CellAnswer, CellContent, Coord, RayResult, WaveColor } from "./models.ts";
import { CONTENT_LABELS, WAVE_LABELS, coordLabel, sameCoord } from "./models.ts";

export type Clock = () => Date;

export type QueryKind = "WAVE" | "CELL" | "PROPOSAL";
export const QUERY_LABELS: Readonly<Record<QueryKind, string>> = {
  WAVE: "Onde",
  CELL: "Case",
  PROPOSAL: "Proposition",
};

/** Un tour de jeu : exactement un des champs `wave`, `cell`, `proposalCorrect`. */
export interface HistoryEntry {
  readonly turn: number;
  readonly timestamp: Date;
  readonly wave?: RayResult;
  readonly cell?: CellAnswer;
  readonly proposalCorrect?: boolean;
}

export function entryKind(entry: HistoryEntry): QueryKind {
  if (entry.wave !== undefined) return "WAVE";
  if (entry.cell !== undefined) return "CELL";
  return "PROPOSAL";
}

export const entryColor = (entry: HistoryEntry): WaveColor | null => entry.wave?.color ?? null;

export const involvesPort = (entry: HistoryEntry, label: string): boolean =>
  entry.wave !== undefined && (entry.wave.entry === label || entry.wave.exit === label);

export function entrySummary(entry: HistoryEntry): string {
  if (entry.wave !== undefined) {
    if (entry.wave.color === null) return `${entry.wave.entry} : signal absorbé`;
    return `${entry.wave.entry} -> ${entry.wave.exit} : ${WAVE_LABELS[entry.wave.color]}`;
  }
  if (entry.cell !== undefined) {
    return `${coordLabel(entry.cell.cell)} : ${CONTENT_LABELS[entry.cell.content]}`;
  }
  return `Proposition : ${entry.proposalCorrect ? "correcte" : "incorrecte"}`;
}

/** Journal ordonné des tours, avec recherche et filtrage. */
export class History {
  readonly #clock: Clock;
  readonly #entries: HistoryEntry[] = [];

  constructor(clock: Clock = () => new Date()) {
    this.#clock = clock;
  }

  get length(): number {
    return this.#entries.length;
  }

  get entries(): readonly HistoryEntry[] {
    return [...this.#entries];
  }

  [Symbol.iterator](): Iterator<HistoryEntry> {
    return this.#entries[Symbol.iterator]();
  }

  #append(entry: HistoryEntry): HistoryEntry {
    this.#entries.push(entry);
    return entry;
  }

  addWave(result: RayResult): HistoryEntry {
    return this.#append({ turn: this.length + 1, timestamp: this.#clock(), wave: result });
  }

  addCell(answer: CellAnswer): HistoryEntry {
    return this.#append({ turn: this.length + 1, timestamp: this.#clock(), cell: answer });
  }

  addProposal(correct: boolean): HistoryEntry {
    return this.#append({
      turn: this.length + 1,
      timestamp: this.#clock(),
      proposalCorrect: correct,
    });
  }

  get(turn: number): HistoryEntry | undefined {
    return turn >= 1 && turn <= this.length ? this.#entries[turn - 1] : undefined;
  }

  /** Onde déjà connue à ce point (comme entrée ou comme sortie). */
  waveAtPort(label: string): HistoryEntry | undefined {
    return this.#entries.find((e) => involvesPort(e, label));
  }

  findCell(cell: Coord): HistoryEntry | undefined {
    return this.#entries.find((e) => e.cell !== undefined && sameCoord(e.cell.cell, cell));
  }

  /** Réponses connues pour les cases interrogées. */
  probedCells(): { cell: Coord; content: CellContent }[] {
    return this.#entries.flatMap((e) =>
      e.cell !== undefined ? [{ cell: e.cell.cell, content: e.cell.content }] : [],
    );
  }

  filter(
    criteria: { kind?: QueryKind | null; color?: WaveColor | null; port?: string | null } = {},
  ): HistoryEntry[] {
    const { kind = null, color = null, port = null } = criteria;
    return this.#entries.filter(
      (e) =>
        (kind === null || entryKind(e) === kind) &&
        (color === null || entryColor(e) === color) &&
        (port === null || involvesPort(e, port)),
    );
  }

  /** Couleurs d'onde déjà observées, dans l'ordre de première apparition. */
  colorsSeen(): WaveColor[] {
    const seen: WaveColor[] = [];
    for (const entry of this.#entries) {
      const color = entryColor(entry);
      if (color !== null && !seen.includes(color)) seen.push(color);
    }
    return seen;
  }
}
