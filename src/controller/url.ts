/** Lecture et écriture des liens de défi (« ?seed=CODE »). Fonctions pures, sans `window`. */

import type { GameOptions } from "../engine/index.ts";
import { DEFAULT_OPTIONS, parseGameCode } from "../engine/index.ts";

/**
 * Partie demandée par l'adresse de la page, ou `null` s'il n'y en a pas (ou si le code est
 * inutilisable). Accepte « ?seed=AMORA%23DN » comme « ?seed=AMORA#DN » : dans ce second cas le
 * navigateur range « #DN » dans l'ancre, qu'on recolle ici.
 */
export function gameFromLocation(
  search: string,
  hash = "",
): { seed: string; options: GameOptions } | null {
  const value = new URLSearchParams(search).get("seed");
  if (value === null || value.trim() === "") return null;
  const anchor = hash.toUpperCase();
  const code = /^#[DN]+$/.test(anchor) && !value.includes("#") ? value + anchor : value;
  try {
    return parseGameCode(code, DEFAULT_OPTIONS);
  } catch {
    return null;
  }
}

/** Lien à partager : le `#` des extensions est encodé pour survivre aux messageries. */
export function shareUrl(base: string, code: string): string {
  return `${base}?seed=${encodeURIComponent(code)}`;
}
