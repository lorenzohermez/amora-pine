import { useEffect, useRef } from "react";

import type { GameController, Snapshot, Tool } from "../../controller/controller.ts";
import { TOOL_KEYS, TOOL_LABELS } from "../../controller/controller.ts";
import type { HistoryEntry, QueryKind } from "../../engine/index.ts";
import { CONTENT_LABELS, WAVE_LABELS, coordLabel, shapeOf } from "../../engine/index.ts";
import { CONTENT_CSS } from "../theme.ts";
import { GemPreview } from "./Board.tsx";
import { Swatch } from "./Swatch.tsx";

interface PanelProps {
  view: Snapshot;
  controller: GameController;
}

// ------------------------------------------------------------------ En-tête et outils

export function Header({ view, controller }: PanelProps) {
  let status: string;
  let tone = "";
  if (view.status === "PLAYING") {
    status = `Tour ${view.turn} · Propositions restantes : ${view.attemptsLeft}`;
  } else if (view.status === "WON") {
    status = "Partie gagnée !";
    tone = "success";
  } else {
    status = "Partie perdue";
    tone = "danger";
  }
  return (
    <header className="header">
      <h1>Amora Pine</h1>
      <p className={`status ${tone}`} aria-live="polite">
        {status}
      </p>
      <button type="button" className="btn" onClick={() => controller.openHelp()}>
        Aide <span className="kbd">H</span>
      </button>
    </header>
  );
}

export function Toolbar({ view, controller }: PanelProps) {
  if (view.isOver) {
    return (
      <p className="toolbar-hint">Touchez un point du bord pour voir le trajet de l&apos;onde.</p>
    );
  }
  const tools: Tool[] = ["PLACE", "PROBE", "NOTE"];
  return (
    <div className="toolbar" role="group" aria-label="Outil actif">
      {tools.map((tool) => (
        <button
          key={tool}
          type="button"
          className={`btn ${view.tool === tool ? "active" : ""}`}
          aria-pressed={view.tool === tool}
          onClick={() => controller.setTool(tool)}
        >
          {TOOL_LABELS[tool]} <span className="kbd">{TOOL_KEYS[tool]}</span>
        </button>
      ))}
    </div>
  );
}

export function MessageBar({ view }: Pick<PanelProps, "view">) {
  const { message } = view;
  return (
    <div className="message" data-tone={message.tone} role="status" aria-live="polite">
      {message.color !== null && <Swatch color={message.color} size={26} />}
      <span>{message.text}</span>
    </div>
  );
}

// ------------------------------------------------------------------ Seed

export function SeedPanel({ view, controller, baseUrl }: PanelProps & { baseUrl: string }) {
  const extras = [view.options.diamond ? "Diamant" : "", view.options.blackBody ? "Corps noir" : ""].filter(Boolean);
  let summary = extras.length > 0 ? extras.join(" + ") : "Partie de base";
  if (view.options.maxAttempts === 1) summary += " · duel";
  const link = `${baseUrl}?seed=${encodeURIComponent(view.gameCode)}`;
  return (
    <section className="panel seed-panel" aria-label="Code de partie">
      <div className="row between wrap">
        <output className="seed-code" data-testid="seed-code" title="Code de partie (seed)">
          {view.gameCode}
        </output>
        <span className="muted small">{summary}</span>
      </div>
      <div className="buttons compact">
        <button type="button" className="btn small" aria-label="Copier le code" title="Copier le code" onClick={() => void controller.copyCode()}>
          Copier
        </button>
        <button type="button" className="btn small" aria-label="Copier le lien" title="Copier le lien de partage" onClick={() => void controller.copyLink(link)}>
          Lien
        </button>
        <button type="button" className="btn small" title="Recommencer cette même partie" onClick={() => controller.replay()}>
          Rejouer
        </button>
        <button type="button" className="btn small" aria-label="Saisir une seed" title="Saisir une seed ou un code d'ami" onClick={() => controller.openForm()}>
          Saisir
        </button>
        <button type="button" className="btn small" title="Nouvelle partie au hasard" onClick={() => controller.newRandom()}>
          Aléatoire
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ Inventaire

export function Inventory({ view, controller }: PanelProps) {
  const total = view.inventory.length;
  return (
    <section className="panel" aria-label="Inventaire des gemmes">
      <div className="row between">
        <h2>Inventaire des gemmes</h2>
        <span className="muted small">
          {view.placedCount}/{total} placées
        </span>
      </div>
      <div className="inventory">
        {view.inventory.map((item) => (
          <button
            key={item.kind}
            type="button"
            className={`tile ${item.selected ? "selected" : ""} ${item.placed ? "placed" : ""}`}
            aria-pressed={item.selected}
            disabled={view.isOver}
            onClick={() => controller.selectGem(item.kind)}
          >
            <GemPreview kind={item.kind} shape={shapeOf(item.kind, item.orientation)} />
            <span className="tile-label">{item.shortLabel}</span>
            <span className="sr-only">{item.placed ? " (posée)" : ""}</span>
          </button>
        ))}
      </div>
      {view.isOver ? (
        <p className="muted small">Contours dorés : votre hypothèse.</p>
      ) : (
        <>
          <div className="buttons compact">
            <button type="button" className="btn small" onClick={() => controller.rotate()}>
              Pivoter <span className="kbd">R</span>
            </button>
            <button type="button" className="btn small" onClick={() => controller.flip()}>
              Retourner <span className="kbd">F</span>
            </button>
            <button type="button" className="btn small" onClick={() => controller.removeSelected()}>
              Retirer
            </button>
            <button type="button" className="btn small" onClick={() => controller.askClear()}>
              Tout effacer
            </button>
          </div>
          <p className={`small ${view.issues.length > 0 ? "danger" : "muted"}`} aria-live="polite">
            {view.issues.length > 0 ? view.issues[0]!.message : "Placement conforme aux règles."}
          </p>
        </>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ Historique

const TIME = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function HistoryRow({
  entry,
  active,
  onPick,
}: {
  entry: HistoryEntry;
  active: boolean;
  onPick: (turn: number) => void;
}) {
  const turn = entry.turn;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // On fait défiler uniquement la liste, jamais la page : sur téléphone, un
    // scrollIntoView() ferait quitter le plateau à chaque onde envoyée.
    const row = ref.current;
    const list = row?.closest<HTMLElement>(".entries");
    if (!active || !row || !list) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [active]);

  let body;
  if (entry.wave !== undefined) {
    const { wave } = entry;
    body = (
      <>
        <span className="route">
          <b className="from">{wave.entry}</b>
          <span aria-hidden="true">→</span>
          <b className="to">{wave.exit ?? "–"}</b>
        </span>
        <span className="what">
          <Swatch color={wave.color} />
          {wave.color === null ? "Absorbé" : WAVE_LABELS[wave.color]}
        </span>
      </>
    );
  } else if (entry.cell !== undefined) {
    const { content } = entry.cell;
    body = (
      <>
        <span className="route">Case {coordLabel(entry.cell.cell)}</span>
        <span className="what">
          {content !== "EMPTY" && <span className="badge" style={{ background: CONTENT_CSS[content] }} />}
          {CONTENT_LABELS[content]}
        </span>
      </>
    );
  } else {
    body = (
      <>
        <span className="route">Proposition</span>
        <span className="what">{entry.proposalCorrect ? "correcte" : "incorrecte"}</span>
      </>
    );
  }
  return (
    <li>
      <button
        ref={ref}
        type="button"
        className={`row-entry ${active ? "active" : ""}`}
        aria-pressed={active}
        onClick={() => onPick(turn)}
      >
        <span className="turn">#{turn}</span>
        {body}
        <time className="time" dateTime={entry.timestamp.toISOString()}>
          {TIME.format(entry.timestamp)}
        </time>
      </button>
    </li>
  );
}

/** Sur téléphone l'historique est sous le plateau : on remonte voir le trajet choisi. */
function revealBoard(): void {
  const board = document.querySelector(".board-wrap");
  if (board === null) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  board.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
}

export function HistoryPanel({ view, controller }: PanelProps) {
  const filters: [string, QueryKind | null][] = [
    ["Tout", null],
    ["Ondes", "WAVE"],
    ["Cases", "CELL"],
  ];
  return (
    <section className="panel history" aria-label="Historique">
      <div className="row between wrap">
        <h2>Historique</h2>
        <div className="buttons compact">
          {filters.map(([label, kind]) => (
            <button
              key={label}
              type="button"
              className={`btn small ${view.filterKind === kind && view.filterColor === null ? "active" : ""}`}
              aria-pressed={view.filterKind === kind && view.filterColor === null}
              onClick={() => controller.setFilter(kind)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className={`btn small ${view.filterColor !== null ? "active" : ""}`}
            aria-pressed={view.filterColor !== null}
            onClick={() => controller.cycleColorFilter()}
          >
            Couleur : {view.filterColor === null ? "toutes" : WAVE_LABELS[view.filterColor]}
          </button>
        </div>
      </div>
      {view.entries.length === 0 ? (
        <p className="empty muted">Aucun tour à afficher.</p>
      ) : (
        <ul className="entries" data-testid="history">
          {view.entries.map((entry) => (
            <HistoryRow
              key={entry.turn}
              entry={entry}
              active={view.highlightTurn === entry.turn}
              onPick={(turn) => {
                controller.pickEntry(turn);
                revealBoard();
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ Actions principales

export function ActionBar({ view, controller }: PanelProps) {
  if (!view.isOver) {
    return (
      <div className="actions">
        <button type="button" className="btn primary" onClick={() => controller.askSubmit()}>
          Valider la solution
        </button>
        <button type="button" className="btn" onClick={() => controller.askGiveUp()}>
          Abandonner
        </button>
      </div>
    );
  }
  return (
    <div className="actions">
      <button type="button" className="btn primary" onClick={() => controller.newRandom()}>
        Nouvelle partie
      </button>
      <button
        type="button"
        className={`btn ${view.showHypothesis ? "active" : ""}`}
        aria-pressed={view.showHypothesis}
        onClick={() => controller.toggleHypothesis()}
      >
        Mon hypothèse
      </button>
      <button
        type="button"
        className={`btn ${view.showAllPaths ? "active" : ""}`}
        aria-pressed={view.showAllPaths}
        onClick={() => controller.toggleAllPaths()}
      >
        Tous les trajets
      </button>
    </div>
  );
}
