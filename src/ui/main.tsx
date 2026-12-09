import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { GameController } from "../controller/controller.ts";
import { gameFromLocation, shareUrl } from "../controller/url.ts";
import { DEFAULT_OPTIONS, randomSeed } from "../engine/index.ts";
import { App } from "./App.tsx";
import { copyText } from "./clipboard.ts";
import "./styles.css";

const start = gameFromLocation(window.location.search, window.location.hash) ?? {
  seed: randomSeed(),
  options: DEFAULT_OPTIONS,
};
const controller = new GameController(start.seed, start.options, {
  randomSeed: () => randomSeed(),
  copyText,
});

// L'adresse suit la partie : actualiser la page rejoue la même mine, et le lien se partage tel quel.
const baseUrl = window.location.origin + window.location.pathname;
let shown = "";
const syncAddress = (): void => {
  const { gameCode } = controller.getSnapshot();
  if (gameCode === shown) return;
  shown = gameCode;
  window.history.replaceState(null, "", shareUrl(window.location.pathname, gameCode));
};
controller.subscribe(syncAddress);
syncAddress();

const root = document.getElementById("root");
if (root === null) throw new Error("Élément #root introuvable.");
createRoot(root).render(
  <StrictMode>
    <App controller={controller} baseUrl={baseUrl} />
  </StrictMode>,
);
