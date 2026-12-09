import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

import type { GameController, Snapshot } from "../../controller/controller.ts";
import { colorMixTable } from "../../engine/index.ts";
import { WAVE_LABELS } from "../../engine/index.ts";
import { readText } from "../clipboard.ts";
import { PIGMENT_COLOR } from "../theme.ts";
import { Swatch } from "./Swatch.tsx";

interface DialogProps {
  title: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  large?: boolean;
}

/** Fenêtre modale native : focus piégé, fond inerte et touche Échap gérés par le navigateur. */
function Dialog({ title, titleId, onClose, children, large = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog !== null && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog ${large ? "large" : ""}`}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // clic sur le fond
      }}
    >
      <div className="dialog-body">
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </dialog>
  );
}

const RULES = [
  "Une onde part d'un bord et file en ligne droite.",
  "Face plane : demi-tour. Face inclinée : virage à angle droit.",
  "Elle prend les couleurs touchées, chacune une seule fois.",
  "Un tour = une onde, une case sondée ou une proposition.",
  "Redemander une réponse déjà connue est gratuit.",
  "Les gemmes ne se touchent pas par un côté (un coin : oui).",
  "Aucune gemme n'est entièrement cachée depuis les bords.",
  "Diamant : dévie sans colorer. Corps noir : absorbe.",
];

const CONTROLS = [
  "Toucher ou cliquer un point du bord : émettre une onde",
  "G / S / N : placer, sonder une case, annoter",
  "R ou molette : pivoter (clic droit ou appui long sur une case vide aussi) ; F : retourner",
  "Toucher une gemme posée : la reprendre ; Suppr : la retirer",
  "Flèches haut / bas : parcourir l'historique",
  "Échap : désélectionner ou fermer une fenêtre",
];

function HelpDialog({ controller }: { controller: GameController }) {
  const mixes = colorMixTable();
  return (
    <Dialog title="Aide" titleId="help-title" onClose={() => controller.closeHelp()} large>
      <div className="help-grid">
        <div>
          <h3>Règles essentielles</h3>
          <ul>
            {RULES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <h3>Commandes</h3>
          <ul>
            {CONTROLS.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Mélange des couleurs</h3>
          <table className="mix">
            <thead>
              <tr>
                <th>Gemmes touchées</th>
                <th>Onde</th>
              </tr>
            </thead>
            <tbody>
              {mixes.map(({ pigments, result }) => (
                <tr key={result}>
                  <td>
                    {pigments.map((p) => (
                      <Swatch key={p} color={PIGMENT_COLOR[p]} size={16} />
                    ))}
                  </td>
                  <td>
                    <Swatch color={result} size={16} /> {WAVE_LABELS[result]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" autoFocus onClick={() => controller.closeHelp()}>
          Fermer
        </button>
      </div>
    </Dialog>
  );
}

function ConfirmDialog({
  confirmation,
  controller,
}: {
  confirmation: NonNullable<Snapshot["confirmation"]>;
  controller: GameController;
}) {
  return (
    <Dialog title={confirmation.title} titleId="confirm-title" onClose={() => controller.cancel()}>
      <p>{confirmation.text}</p>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={() => controller.cancel()}>
          Annuler
        </button>
        <button type="button" className="btn primary" autoFocus onClick={() => controller.confirm()}>
          Confirmer
        </button>
      </div>
    </Dialog>
  );
}

function FormDialog({
  form,
  controller,
}: {
  form: NonNullable<Snapshot["form"]>;
  controller: GameController;
}) {
  const options: { name: "diamond" | "blackBody" | "duel"; label: string; checked: boolean; locked: boolean }[] = [
    { name: "diamond", label: "Extension Diamant", checked: form.effectiveDiamond, locked: form.forcedByCode },
    { name: "blackBody", label: "Extension Corps noir", checked: form.effectiveBlackBody, locked: form.forcedByCode },
    { name: "duel", label: "Duel : une seule proposition (sinon deux)", checked: form.duel, locked: false },
  ];
  return (
    <Dialog title="Nouvelle partie" titleId="form-title" onClose={() => controller.closeForm()}>
      <label className="field" htmlFor="seed-input">
        Seed ou code reçu d&apos;un ami (vide : au hasard)
      </label>
      <div className="field-row">
        <input
          id="seed-input"
          data-testid="seed-input"
          type="text"
          value={form.text}
          autoFocus
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={35}
          placeholder="K7Q2MX ou K7Q2MX#DN"
          onChange={(e) => controller.setFormText(e.target.value)}
        />
        <button
          type="button"
          className="btn"
          onClick={() => {
            void readText().then((text) => controller.pasteIntoForm(text));
          }}
        >
          Coller
        </button>
      </div>
      {options.map((option) => (
        <label key={option.name} className="check">
          <input
            type="checkbox"
            checked={option.checked}
            disabled={option.locked}
            onChange={() => controller.toggleFormOption(option.name)}
          />
          {option.label}
        </label>
      ))}
      {form.forcedByCode && <p className="muted small">Extensions fixées par le code saisi.</p>}
      {form.error !== "" && (
        <p className="danger small" role="alert">
          {form.error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={() => controller.closeForm()}>
          Annuler
        </button>
        <button type="button" className="btn primary" onClick={() => controller.submitForm()}>
          Lancer
        </button>
      </div>
    </Dialog>
  );
}

/** Une seule fenêtre à la fois, dans le même ordre de priorité que la version Pygame. */
export function Dialogs({ view, controller }: { view: Snapshot; controller: GameController }) {
  if (view.form !== null) return <FormDialog form={view.form} controller={controller} />;
  if (view.confirmation !== null) return <ConfirmDialog confirmation={view.confirmation} controller={controller} />;
  if (view.helpOpen) return <HelpDialog controller={controller} />;
  return null;
}
