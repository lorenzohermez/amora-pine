import { useEffect } from "react";

import type { GameController } from "../controller/controller.ts";
import { ActionBar, Header, HistoryPanel, Inventory, MessageBar, SeedPanel, Toolbar } from "./components/Panels.tsx";
import { Board } from "./components/Board.tsx";
import { Dialogs } from "./components/Dialogs.tsx";
import { VIEW_H, VIEW_W } from "./geometry.ts";
import { useMediaQuery, useSnapshot } from "./hooks.ts";

/** Deux colonnes (plateau | panneaux) en paysage ; une colonne qui défile sinon. */
export const WIDE_QUERY = "(min-width: 700px) and (min-aspect-ratio: 11/10)";

const EDITABLE = "input, textarea, select, [contenteditable='true']";

/** Transmet le clavier au contrôleur, sauf pendant la saisie de texte. */
function useShortcuts(controller: GameController): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      const typing = target?.closest(EDITABLE) != null;
      if (typing && e.key !== "Enter" && e.key !== "Escape") return;
      if (controller.handleKey(e.key, { ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey })) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller]);
}

export function App({ controller, baseUrl }: { controller: GameController; baseUrl: string }) {
  const view = useSnapshot(controller);
  const wide = useMediaQuery(WIDE_QUERY);
  useShortcuts(controller);

  return (
    <div className="app" data-over={view.isOver} data-layout={wide ? "wide" : "narrow"}>
      <Header view={view} controller={controller} />
      <main className="stage">
        <div className="board-wrap" style={{ aspectRatio: wide ? undefined : `${VIEW_W} / ${VIEW_H}` }}>
          <Board view={view} controller={controller} wide={wide} />
        </div>
        <Toolbar view={view} controller={controller} />
        <MessageBar view={view} />
      </main>
      <aside className="side">
        <SeedPanel view={view} controller={controller} baseUrl={baseUrl} />
        <Inventory view={view} controller={controller} />
        <HistoryPanel view={view} controller={controller} />
      </aside>
      <ActionBar view={view} controller={controller} />
      <Dialogs view={view} controller={controller} />
    </div>
  );
}
