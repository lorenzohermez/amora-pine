/**
 * Contrôleur de l'interface : traduit les actions du joueur en appels au moteur et expose un
 * état prêt à dessiner. Aucune dépendance à React ni au navigateur : il se teste avec Node.
 *
 * Règle d'architecture : ni ce fichier ni les composants React ne calculent de trajectoire,
 * de couleur ou de règle de placement ; tout vient de `engine`.
 */

import type {
  CellContent,
  Coord,
  GameOptions,
  GameStatus,
  GemKind,
  HistoryEntry,
  NoteMark,
  Orientation,
  Piece,
  PlacementIssue,
  QueryKind,
  RayResult,
  RayTrace,
  WaveColor,
} from "../engine/index.ts";
import {
  GEM_SPECS,
  GameSession,
  MAX_SEED_LENGTH,
  PORTS,
  WAVE_LABELS,
  entrySummary,
  gameOptions,
  gemKinds,
  isAbsorbed,
  isInside,
  parseGameCode,
  randomSeed,
  sameCoord,
  validatePlacement,
} from "../engine/index.ts";

// ------------------------------------------------------------------ Types exposés à l'interface

export type Tool = "PLACE" | "PROBE" | "NOTE";
export const TOOL_LABELS: Readonly<Record<Tool, string>> = {
  PLACE: "Placer les gemmes",
  PROBE: "Sonder une case",
  NOTE: "Notes",
};
export const TOOL_KEYS: Readonly<Record<Tool, string>> = { PLACE: "G", PROBE: "S", NOTE: "N" };

export type Tone = "normal" | "muted" | "danger" | "success";
export interface Message {
  readonly text: string;
  readonly color: WaveColor | null;
  readonly tone: Tone;
}

export interface NewGameForm {
  readonly text: string;
  readonly diamond: boolean;
  readonly blackBody: boolean;
  readonly duel: boolean;
  readonly error: string;
}

export type ConfirmationKind = "submit" | "give_up" | "clear" | "replay" | "new_random";
export interface Confirmation {
  readonly kind: ConfirmationKind;
  readonly title: string;
  readonly text: string;
}

export type Button = "primary" | "secondary";

export interface InventoryItem {
  readonly kind: GemKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly placed: boolean;
  readonly selected: boolean;
  readonly orientation: Orientation;
}

export type PortRole = "entry" | "exit" | null;
export interface PortView {
  readonly label: string;
  /** Tour où l'onde a été posée ou lue, `null` si ce point est encore inconnu. */
  readonly turn: number | null;
  readonly color: WaveColor | null;
  readonly absorbed: boolean;
  readonly role: PortRole;
}

export interface FormView extends NewGameForm {
  /** Extensions réellement appliquées (un suffixe « #D » ou « #N » dans le code l'emporte). */
  readonly effectiveDiamond: boolean;
  readonly effectiveBlackBody: boolean;
  readonly forcedByCode: boolean;
}

/** Tout ce que l'interface a besoin de dessiner. Instantané immuable pour React. */
export interface Snapshot {
  readonly version: number;
  readonly seed: string;
  readonly gameCode: string;
  readonly options: GameOptions;
  readonly status: GameStatus;
  readonly isOver: boolean;
  readonly turn: number;
  readonly attemptsLeft: number;

  readonly tool: Tool;
  readonly selected: GemKind | null;
  readonly hover: Coord | null;

  readonly inventory: readonly InventoryItem[];
  readonly placedCount: number;
  /** Gemmes à dessiner sur le plateau : l'hypothèse, ou la mine une fois la partie finie. */
  readonly boardPieces: readonly Piece[];
  /** Hypothèse du joueur (contours dorés en fin de partie). */
  readonly hypothesisPieces: readonly Piece[];
  readonly flaggedKinds: ReadonlySet<GemKind>;
  readonly issues: readonly PlacementIssue[];
  readonly notes: readonly { cell: Coord; mark: NoteMark }[];
  readonly probes: readonly { cell: Coord; content: CellContent }[];
  readonly ghost: { piece: Piece; fits: boolean } | null;
  readonly hoveredPiece: Piece | null;

  readonly ports: readonly PortView[];
  readonly entries: readonly HistoryEntry[];
  readonly totalEntries: number;
  readonly filterKind: QueryKind | null;
  readonly filterColor: WaveColor | null;
  readonly highlightTurn: number | null;
  readonly highlighted: HistoryEntry | null;

  readonly pulse: RayResult | null;
  readonly trace: RayTrace | null;
  readonly allTraces: readonly RayTrace[];
  /** Change à chaque nouvelle animation : l'interface redémarre alors son compteur de temps. */
  readonly animationId: number;
  readonly showHypothesis: boolean;
  readonly showAllPaths: boolean;

  readonly message: Message;
  readonly form: FormView | null;
  readonly confirmation: Confirmation | null;
  readonly helpOpen: boolean;
}

/** Services fournis par le navigateur (ou par les tests). */
export interface ControllerDeps {
  readonly randomSeed: () => string;
  readonly copyText: (text: string) => Promise<boolean>;
  readonly clock?: () => Date;
}

export const defaultDeps: ControllerDeps = {
  randomSeed: () => randomSeed(),
  copyText: () => Promise.resolve(false),
};

export const WELCOME = "Cliquez sur un point du bord pour émettre une onde.";

const isPrintable = (char: string): boolean => char === " " || !/[\p{C}\p{Z}]/u.test(char);
const cleanText = (text: string): string =>
  [...text].filter(isPrintable).join("").slice(0, MAX_SEED_LENGTH + 3);

// ------------------------------------------------------------------ Contrôleur

export class GameController {
  readonly #deps: ControllerDeps;
  readonly #listeners = new Set<() => void>();
  #snapshot: Snapshot | null = null;
  #version = 0;
  #animationId = 0;

  #session!: GameSession;
  #tool: Tool = "PLACE";
  #selected: GemKind | null = null;
  #hover: Coord | null = null;
  #highlightTurn: number | null = null;
  #filterKind: QueryKind | null = null;
  #filterColor: WaveColor | null = null;
  #pulse: RayResult | null = null;
  #trace: RayTrace | null = null;
  #showAllPaths = false;
  #showHypothesis = true;
  #message: Message = { text: WELCOME, color: null, tone: "normal" };
  #form: NewGameForm | null = null;
  #confirmation: Confirmation | null = null;
  #helpOpen = false;

  constructor(seed: string, options: GameOptions, deps: ControllerDeps = defaultDeps) {
    this.#deps = deps;
    this.startGame(seed, options);
  }

  // ---------------------------------------------------------------- Abonnements (React)

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  readonly getSnapshot = (): Snapshot => {
    this.#snapshot ??= this.#buildSnapshot();
    return this.#snapshot;
  };

  #changed(): void {
    this.#version += 1;
    this.#snapshot = null;
    for (const listener of [...this.#listeners]) listener();
  }

  #say(text: string, color: WaveColor | null = null, tone: Tone = "normal"): void {
    this.#message = { text, color, tone };
  }

  // ---------------------------------------------------------------- Nouvelle partie

  startGame(seed: string, options: GameOptions): void {
    this.#session = new GameSession(seed, options, this.#deps.clock);
    this.#tool = "PLACE";
    this.#selected = this.#session.hypothesis.kinds[0] ?? null;
    this.#highlightTurn = null;
    this.#filterKind = null;
    this.#filterColor = null;
    this.#pulse = null;
    this.#trace = null;
    this.#showAllPaths = false;
    this.#showHypothesis = true;
    this.#message = { text: WELCOME, color: null, tone: "normal" };
    this.#changed();
  }

  /** Demande confirmation seulement si une partie entamée serait perdue. */
  #unlessConfirmed(kind: ConfirmationKind, title: string, action: () => void): void {
    if (this.#session.history.length > 0 && !this.#session.isOver) {
      this.#confirmation = { kind, title, text: "La partie en cours sera perdue." };
      this.#changed();
    } else {
      action();
    }
  }

  replay(): void {
    const { seed, options } = this.#session;
    this.#unlessConfirmed("replay", "Rejouer cette seed ?", () => this.startGame(seed, options));
  }

  newRandom(): void {
    const { options } = this.#session;
    this.#unlessConfirmed("new_random", "Nouvelle mine aléatoire ?", () =>
      this.startGame(this.#deps.randomSeed(), options),
    );
  }

  // ---------------------------------------------------------------- Tirs et questions

  onPort(label: string): void {
    if (this.#modalOpen) return;
    if (this.#session.isOver) {
      this.#highlightTurn = null;
      this.#showTrace(label);
    } else {
      const { entry, isNew } = this.#session.fire(label);
      this.#focus(entry, isNew);
    }
    this.#changed();
  }

  #probe(cell: Coord): void {
    const { entry, isNew } = this.#session.probe(cell);
    this.#focus(entry, isNew);
  }

  /** Met un tour en évidence (nouveau, redemandé ou choisi dans l'historique). */
  #focus(entry: HistoryEntry, isNew: boolean): void {
    this.#highlightTurn = entry.turn;
    const prefix = isNew ? `Tour ${entry.turn}` : `Déjà connu (tour ${entry.turn}, gratuit)`;
    if (entry.wave !== undefined) {
      if (this.#session.isOver) this.#showTrace(entry.wave.entry);
      else {
        this.#pulse = entry.wave;
        this.#animationId += 1;
      }
    } else {
      this.#pulse = null;
      this.#trace = null;
    }
    const color = entry.wave?.color ?? null;
    this.#say(`${prefix} - ${entrySummary(entry)}`, color);
  }

  #showTrace(label: string): void {
    this.#trace = this.#session.revealTrace(label);
    this.#pulse = null;
    this.#animationId += 1;
    const { result } = this.#trace;
    if (result.color === null) this.#say(`Trajet depuis ${label} : signal absorbé.`);
    else this.#say(`Trajet ${label} -> ${result.exit} : ${WAVE_LABELS[result.color]}`, result.color);
  }

  // ---------------------------------------------------------------- Plateau

  setHover(cell: Coord | null): void {
    const next = cell !== null && isInside(cell) ? cell : null;
    const unchanged =
      next === null || this.#hover === null ? next === this.#hover : sameCoord(next, this.#hover);
    if (unchanged) return;
    this.#hover = next;
    this.#changed();
  }

  boardClick(cell: Coord, button: Button): void {
    if (this.#session.isOver || this.#modalOpen || !isInside(cell)) return;
    this.#hover = cell;
    const hypothesis = this.#session.hypothesis;
    if (this.#tool === "PROBE") {
      if (button === "primary") this.#probe(cell);
    } else if (this.#tool === "NOTE") {
      if (button === "primary") hypothesis.cycleNote(cell);
      else hypothesis.clearNote(cell);
    } else {
      this.#placeOrPickUp(cell, button);
    }
    this.#changed();
  }

  #placeOrPickUp(cell: Coord, button: Button): void {
    const hypothesis = this.#session.hypothesis;
    const placed = hypothesis.pieceAt(cell);
    if (button === "secondary") {
      if (placed !== undefined) {
        hypothesis.remove(placed.kind);
        this.#selected = placed.kind;
        this.#say(`${GEM_SPECS[placed.kind].label} : retiré du plateau.`);
      } else {
        this.#transform(false);
      }
    } else if (placed !== undefined) {
      hypothesis.remove(placed.kind);
      this.#selected = placed.kind;
      this.#say(`${GEM_SPECS[placed.kind].label} en main : cliquez pour la reposer.`);
    } else if (this.#selected === null) {
      this.#say("Choisissez d'abord une gemme dans l'inventaire.", null, "muted");
    } else {
      const { piece, fits } = hypothesis.preview(this.#selected, cell);
      if (!fits || !hypothesis.place(piece)) {
        this.#say("Impossible ici : la gemme en chevaucherait une autre.", null, "danger");
        return;
      }
      this.#selected = hypothesis.unplaced()[0] ?? null;
      this.#say(`${GEM_SPECS[piece.kind].label} posé.`);
    }
  }

  get #hoveredPiece(): Piece | undefined {
    if (this.#hover === null || this.#tool !== "PLACE") return undefined;
    return this.#session.hypothesis.pieceAt(this.#hover);
  }

  /** Pivote ou retourne la gemme survolée, sinon la gemme sélectionnée. */
  #transform(flip: boolean): void {
    if (this.#session.isOver) return;
    const kind = this.#hoveredPiece?.kind ?? this.#selected;
    if (kind === null) return;
    const hypothesis = this.#session.hypothesis;
    if (flip ? hypothesis.flip(kind) : hypothesis.rotate(kind)) return;
    if (flip && !GEM_SPECS[kind].flippable) {
      this.#say("Cette gemme ne peut pas être retournée.", null, "danger");
    } else {
      this.#say("Rotation impossible : il n'y a pas la place.", null, "danger");
    }
  }

  rotate(): void {
    this.#transform(false);
    this.#changed();
  }

  flip(): void {
    this.#transform(true);
    this.#changed();
  }

  removeHovered(): void {
    const hovered = this.#hoveredPiece;
    if (hovered !== undefined && !this.#session.isOver) {
      this.#session.hypothesis.remove(hovered.kind);
      this.#selected = hovered.kind;
      this.#changed();
    }
  }

  /** Reprend en main la gemme sélectionnée si elle est posée (bouton « Retirer »). */
  removeSelected(): void {
    const kind = this.#selected;
    if (kind === null || this.#session.isOver) return;
    if (this.#session.hypothesis.remove(kind) !== undefined) {
      this.#say(`${GEM_SPECS[kind].label} : retiré du plateau.`);
      this.#changed();
    }
  }

  selectGem(kind: GemKind): void {
    if (this.#session.isOver) return;
    this.#selected = kind;
    this.#tool = "PLACE";
    this.#changed();
  }

  setTool(tool: Tool): void {
    if (this.#session.isOver) return;
    this.#tool = tool;
    const hints: Record<Tool, string> = {
      PLACE: "Placez vos hypothèses : R pour pivoter, F pour retourner.",
      PROBE: "Touchez une case pour demander ce qu'elle contient (1 tour).",
      NOTE: "Touchez : changer l'annotation. Clic droit ou appui long : l'effacer.",
    };
    this.#say(hints[tool], null, "muted");
    this.#changed();
  }

  // ---------------------------------------------------------------- Validation et fin de partie

  askSubmit(): void {
    if (this.#session.isOver) return;
    const issues = validatePlacement(
      this.#session.hypothesis.pieces,
      gemKinds(this.#session.options),
    );
    if (issues.length > 0) {
      const more = issues.length > 1 ? ` (+${issues.length - 1} autre(s))` : "";
      this.#say(`Proposition irrégulière - ${issues[0]!.message}${more}`, null, "danger");
    } else {
      this.#confirmation = {
        kind: "submit",
        title: "Valider la solution ?",
        text: `Propositions restantes : ${this.#session.attemptsLeft}. Une erreur en consomme une.`,
      };
    }
    this.#changed();
  }

  #submit(): void {
    const outcome = this.#session.submit();
    if (outcome.correct) {
      this.#endGame();
      this.#say(`Bravo ! Mine résolue en ${this.#session.history.length} tours.`, null, "success");
    } else if (this.#session.status === "LOST") {
      this.#endGame();
      this.#say("Solution incorrecte : partie perdue. Voici la mine.", null, "danger");
    } else {
      this.#say(
        `Solution incorrecte. Propositions restantes : ${this.#session.attemptsLeft}.`,
        null,
        "danger",
      );
    }
  }

  askGiveUp(): void {
    if (this.#session.isOver) return;
    this.#confirmation = {
      kind: "give_up",
      title: "Abandonner la partie ?",
      text: "La solution sera révélée.",
    };
    this.#changed();
  }

  #giveUp(): void {
    this.#session.giveUp();
    this.#endGame();
    this.#say("Partie abandonnée. Touchez un bord ou l'historique pour voir les trajets.");
  }

  #endGame(): void {
    this.#selected = null;
    this.#pulse = null;
    this.#trace = null;
    this.#highlightTurn = null;
  }

  askClear(): void {
    if (this.#session.isOver) return;
    this.#confirmation = {
      kind: "clear",
      title: "Tout effacer ?",
      text: "Vos gemmes et vos notes seront retirées.",
    };
    this.#changed();
  }

  confirm(): void {
    const pending = this.#confirmation;
    if (pending === null) return;
    this.#confirmation = null;
    switch (pending.kind) {
      case "submit":
        this.#submit();
        break;
      case "give_up":
        this.#giveUp();
        break;
      case "clear":
        this.#session.hypothesis.clear();
        this.#selected = this.#session.hypothesis.kinds[0] ?? null;
        break;
      case "replay":
        this.startGame(this.#session.seed, this.#session.options);
        return;
      case "new_random":
        this.startGame(this.#deps.randomSeed(), this.#session.options);
        return;
    }
    this.#changed();
  }

  cancel(): void {
    if (this.#confirmation !== null) {
      this.#confirmation = null;
      this.#changed();
    }
  }

  // ---------------------------------------------------------------- Formulaire « Saisir une seed »

  openForm(): void {
    this.#form = {
      text: "",
      diamond: false,
      blackBody: false,
      duel: this.#session.options.maxAttempts === 1,
      error: "",
    };
    this.#changed();
  }

  closeForm(): void {
    if (this.#form !== null) {
      this.#form = null;
      this.#changed();
    }
  }

  setFormText(text: string): void {
    if (this.#form === null) return;
    this.#form = { ...this.#form, text: cleanText(text), error: "" };
    this.#changed();
  }

  toggleFormOption(name: "diamond" | "blackBody" | "duel"): void {
    if (this.#form === null) return;
    this.#form = { ...this.#form, [name]: !this.#form[name] };
    this.#changed();
  }

  /** Reçoit le texte du presse-papiers (lu par l'interface) : seule la première ligne compte. */
  pasteIntoForm(clipboard: string): void {
    if (this.#form === null) return;
    const first = clipboard.trim().split(/\r?\n/)[0]?.trim() ?? "";
    this.#form =
      first === ""
        ? { ...this.#form, error: "Presse-papiers vide ou inaccessible : collez avec Ctrl+V." }
        : { ...this.#form, text: cleanText(first), error: "" };
    this.#changed();
  }

  submitForm(): void {
    const form = this.#form;
    if (form === null) return;
    const options = gameOptions({
      diamond: form.diamond,
      blackBody: form.blackBody,
      maxAttempts: form.duel ? 1 : 2,
    });
    let seed: string;
    let chosen: GameOptions;
    try {
      if (form.text.trim() !== "") ({ seed, options: chosen } = parseGameCode(form.text, options));
      else [seed, chosen] = [this.#deps.randomSeed(), options];
    } catch (error) {
      this.#form = { ...form, error: error instanceof Error ? error.message : String(error) };
      this.#changed();
      return;
    }
    this.#form = null;
    this.startGame(seed, chosen);
  }

  #formView(form: NewGameForm): FormView {
    let [effectiveDiamond, effectiveBlackBody, forcedByCode] = [form.diamond, form.blackBody, false];
    if (form.text.includes("#")) {
      try {
        const low = parseGameCode(form.text, gameOptions()).options;
        const high = parseGameCode(form.text, gameOptions({ diamond: true, blackBody: true })).options;
        if (low.diamond === high.diamond && low.blackBody === high.blackBody) {
          [effectiveDiamond, effectiveBlackBody, forcedByCode] = [low.diamond, low.blackBody, true];
        }
      } catch {
        // code incomplet : les cases à cocher restent maîtres
      }
    }
    return { ...form, effectiveDiamond, effectiveBlackBody, forcedByCode };
  }

  // ---------------------------------------------------------------- Copie du code

  async copyCode(): Promise<void> {
    const code = this.#session.gameCode;
    const done = await this.#deps.copyText(code);
    // Le code reste affiché : un navigateur peut refuser la copie sans le dire.
    if (done) this.#say(`Code « ${code} » copié dans le presse-papiers.`, null, "success");
    else this.#say(`Copie impossible ici. Code à noter : ${code}`, null, "danger");
    this.#changed();
  }

  async copyLink(url: string): Promise<void> {
    const done = await this.#deps.copyText(url);
    if (done) this.#say("Lien de défi copié dans le presse-papiers.", null, "success");
    else this.#say(`Copie impossible ici. Lien à noter : ${url}`, null, "danger");
    this.#changed();
  }

  // ---------------------------------------------------------------- Historique

  /** Tours affichés, du plus récent au plus ancien. */
  #listedEntries(): HistoryEntry[] {
    return this.#session.history
      .filter({ kind: this.#filterKind, color: this.#filterColor })
      .reverse();
  }

  browseHistory(step: number): void {
    const entries = this.#listedEntries();
    if (entries.length === 0) return;
    const turns = entries.map((e) => e.turn);
    const current = this.#highlightTurn === null ? -1 : turns.indexOf(this.#highlightTurn);
    const index = current === -1 ? 0 : Math.max(0, Math.min(current + step, turns.length - 1));
    this.#focus(entries[index]!, false);
    this.#changed();
  }

  pickEntry(turn: number): void {
    const entry = this.#session.history.get(turn);
    if (entry === undefined) return;
    if (this.#highlightTurn === turn) {
      this.#highlightTurn = null;
      this.#trace = null;
    } else {
      this.#focus(entry, false);
    }
    this.#changed();
  }

  setFilter(kind: QueryKind | null): void {
    this.#filterKind = kind;
    this.#filterColor = null;
    this.#changed();
  }

  cycleColorFilter(): void {
    const choices: (WaveColor | null)[] = [null, ...this.#session.history.colorsSeen()];
    const index = Math.max(0, choices.indexOf(this.#filterColor));
    this.#filterColor = choices[(index + 1) % choices.length] ?? null;
    this.#filterKind = null;
    this.#changed();
  }

  toggleHypothesis(): void {
    this.#showHypothesis = !this.#showHypothesis;
    this.#changed();
  }

  toggleAllPaths(): void {
    this.#showAllPaths = !this.#showAllPaths;
    this.#changed();
  }

  // ---------------------------------------------------------------- Aide et clavier

  get #modalOpen(): boolean {
    return this.#helpOpen || this.#form !== null || this.#confirmation !== null;
  }

  openHelp(): void {
    this.#helpOpen = true;
    this.#changed();
  }

  closeHelp(): void {
    if (this.#helpOpen) {
      this.#helpOpen = false;
      this.#changed();
    }
  }

  deselect(): void {
    this.#selected = null;
    this.#highlightTurn = null;
    this.#trace = null;
    this.#changed();
  }

  /** Ferme la fenêtre ouverte, quelle qu'elle soit (touche Échap, clic en dehors). */
  closeModal(): void {
    this.#form = null;
    this.#confirmation = null;
    this.#helpOpen = false;
    this.#changed();
  }

  /** Raccourcis clavier. Retourne vrai si la touche a été utilisée. */
  handleKey(key: string, modifiers: { ctrl?: boolean; meta?: boolean; alt?: boolean } = {}): boolean {
    if (modifiers.ctrl || modifiers.meta || modifiers.alt) return false;
    if (this.#form !== null) {
      if (key === "Escape") this.closeForm();
      else if (key === "Enter") this.submitForm();
      else return false;
      return true;
    }
    if (this.#confirmation !== null) {
      if (key === "Escape") this.cancel();
      else if (key === "Enter") this.confirm();
      else return false;
      return true;
    }
    if (this.#helpOpen) {
      if (key === "Escape" || key.toLowerCase() === "h") this.closeHelp();
      else return false;
      return true;
    }
    const shortcuts: Record<string, () => void> = {
      r: () => this.rotate(),
      f: () => this.flip(),
      g: () => this.setTool("PLACE"),
      s: () => this.setTool("PROBE"),
      n: () => this.setTool("NOTE"),
      h: () => this.openHelp(),
      ArrowUp: () => this.browseHistory(-1),
      ArrowDown: () => this.browseHistory(1),
      Delete: () => this.removeHovered(),
      Backspace: () => this.removeHovered(),
      Escape: () => this.deselect(),
    };
    const action = shortcuts[key.length === 1 ? key.toLowerCase() : key];
    if (action === undefined) return false;
    // Sans historique, les flèches laissent la page défiler.
    if ((key === "ArrowUp" || key === "ArrowDown") && this.#listedEntries().length === 0) return false;
    action();
    return true;
  }

  // ---------------------------------------------------------------- Instantané

  #buildSnapshot(): Snapshot {
    const session = this.#session;
    const hypothesis = session.hypothesis;
    const over = session.isOver;
    const issues = over ? [] : hypothesis.issues();
    const highlighted =
      this.#highlightTurn === null ? null : (session.history.get(this.#highlightTurn) ?? null);
    const wave = highlighted?.wave;

    const ports = PORTS.map((port): PortView => {
      const known = session.history.waveAtPort(port.label);
      const result = known?.wave;
      let role: PortRole = null;
      if (wave !== undefined && port.label === wave.entry) role = "entry";
      else if (wave !== undefined && port.label === wave.exit) role = "exit";
      return {
        label: port.label,
        turn: known?.turn ?? null,
        color: result?.color ?? null,
        absorbed: result !== undefined && isAbsorbed(result),
        role,
      };
    });

    const kinds = hypothesis.kinds;
    const inventory = kinds.map((kind): InventoryItem => ({
      kind,
      label: GEM_SPECS[kind].label,
      shortLabel: GEM_SPECS[kind].shortLabel,
      placed: hypothesis.piece(kind) !== undefined,
      selected: this.#selected === kind,
      orientation: hypothesis.orientation(kind),
    }));

    let ghost: Snapshot["ghost"] = null;
    if (!over && !this.#modalOpen && this.#hover !== null && this.#tool === "PLACE") {
      if (hypothesis.pieceAt(this.#hover) === undefined && this.#selected !== null) {
        ghost = hypothesis.preview(this.#selected, this.#hover);
      }
    }

    return {
      version: this.#version,
      seed: session.seed,
      gameCode: session.gameCode,
      options: session.options,
      status: session.status,
      isOver: over,
      turn: session.history.length + 1,
      attemptsLeft: session.attemptsLeft,
      tool: this.#tool,
      selected: this.#selected,
      hover: this.#hover,
      inventory,
      placedCount: kinds.length - hypothesis.unplaced().length,
      boardPieces: over ? session.solution().pieces : hypothesis.pieces,
      hypothesisPieces: hypothesis.pieces,
      flaggedKinds: new Set(issues.flatMap((issue) => issue.kinds)),
      issues,
      notes: over ? [] : hypothesis.notes(),
      probes: session.history.probedCells(),
      ghost,
      hoveredPiece: this.#hoveredPiece ?? null,
      ports,
      entries: this.#listedEntries(),
      totalEntries: session.history.length,
      filterKind: this.#filterKind,
      filterColor: this.#filterColor,
      highlightTurn: this.#highlightTurn,
      highlighted,
      pulse: this.#pulse,
      trace: this.#trace,
      allTraces:
        over && this.#showAllPaths
          ? [...session.history].flatMap((e) =>
              e.wave === undefined ? [] : [session.revealTrace(e.wave.entry)],
            )
          : [],
      animationId: this.#animationId,
      showHypothesis: this.#showHypothesis,
      showAllPaths: this.#showAllPaths,
      message: this.#message,
      form: this.#form === null ? null : this.#formView(this.#form),
      confirmation: this.#confirmation,
      helpOpen: this.#helpOpen,
    };
  }
}
