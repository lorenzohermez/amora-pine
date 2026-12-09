import { useEffect, useState, useSyncExternalStore } from "react";

import type { GameController, Snapshot } from "../controller/controller.ts";

/** État du contrôleur, relu à chaque changement (l'instantané est immuable). */
export function useSnapshot(controller: GameController): Snapshot {
  return useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = (): void => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/**
 * Secondes écoulées depuis le début de l'animation `animationId`, plafonnées à `duration`.
 * Redémarre à zéro à chaque nouvel identifiant ; saute à la fin si l'utilisateur préfère
 * réduire les animations.
 */
export function useElapsed(animationId: number, duration: number): number {
  const [state, setState] = useState({ id: animationId, elapsed: duration });
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || animationId === 0) {
      setState({ id: animationId, elapsed: duration });
      return undefined;
    }
    const start = performance.now();
    let frame = 0;
    const tick = (now: number): void => {
      const elapsed = Math.min((now - start) / 1000, duration);
      setState({ id: animationId, elapsed });
      if (elapsed < duration) frame = requestAnimationFrame(tick);
    };
    setState({ id: animationId, elapsed: 0 });
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [animationId, duration]);
  // Pendant l'image qui suit un changement d'identifiant, on repart de zéro (pas de scintillement).
  return state.id === animationId ? state.elapsed : 0;
}
