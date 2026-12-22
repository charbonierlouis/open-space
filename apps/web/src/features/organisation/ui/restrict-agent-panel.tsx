"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { AgentCapability } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import type { Agent } from "../domain/agent";
import type { Result } from "../domain/result";
import {
  DEFAULT_RESTRICTION,
  describeRestrictFailure,
  restrictActionLabel,
  restrictionConfirmation,
  restrictionRows,
  continueBlockedReason,
  toggleCapability,
} from "./restrict-agent-view";

type Step = "closed" | "choosing" | "confirming";

const secondary = `min-h-11 rounded-xl border border-line-strong bg-surface2 px-4 py-2 text-sm font-bold hover:bg-line ${FOCUS_RING}`;
const primary = `min-h-11 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:bg-accent-hover aria-disabled:cursor-not-allowed aria-disabled:opacity-50 ${FOCUS_RING}`;

/**
 * « Restreindre » un agent d'avant les permissions (#185), en trois temps : le bouton, le choix des
 * capacités (lecture pré-cochée, ce qui n'est pas coché affiche « Jamais »), puis la confirmation
 * (définitif, effet immédiat). Le focus suit : titre du choix à
 * l'ouverture, bouton à l'annulation, titre du choix au retour. Après succès, c'est le parent
 * (`onRestricted`) qui prend le focus. Un refus est remonté au parent (`onFailure`), qui l'affiche en texte (`role="alert"`).
 */
export function RestrictAgentPanel({
  agent,
  restrict,
  onRestricted,
  onFailure,
}: {
  agent: Agent;
  restrict: (
    capabilities: readonly AgentCapability[],
  ) => Promise<Result<Agent, AgentChangeFailure>>;
  onRestricted: () => void;
  /** Le refus (ou `null` : plus de refus) est montré par le parent, qui reste monté si la liste relue démonte ce panneau. */
  onFailure: (message: string | null) => void;
}) {
  const uid = useId();
  const [step, setStep] = useState<Step>("closed");
  const [selected, setSelected] = useState<readonly AgentCapability[]>(DEFAULT_RESTRICTION);
  const [pending, setPending] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const choiceTitle = useRef<HTMLHeadingElement>(null);
  const confirmTitle = useRef<HTMLHeadingElement>(null);
  // Le focus ne bouge qu'après une action de l'utilisateur, jamais au premier rendu.
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    const target = step === "closed" ? trigger : step === "choosing" ? choiceTitle : confirmTitle;
    target.current?.focus();
  }, [step]);

  const go = (next: Step) => {
    moveFocus.current = true;
    onFailure(null);
    setStep(next);
  };

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    onFailure(null);
    const result = await restrict(selected);
    setPending(false);
    if (result.ok) onRestricted();
    else onFailure(describeRestrictFailure(result.error, agent.name));
  };

  if (step === "closed") {
    return (
      <div>
        <button
          ref={trigger}
          type="button"
          onClick={() => {
            setSelected(DEFAULT_RESTRICTION);
            go("choosing");
          }}
          className={`min-h-11 rounded-xl border border-line-strong bg-surface2 px-4 py-2 text-sm font-bold text-ink hover:bg-line ${FOCUS_RING}`}
        >
          {restrictActionLabel(agent.name)}
        </button>
      </div>
    );
  }

  if (step === "choosing") {
    const rows = restrictionRows(agent, selected);
    const blocked = continueBlockedReason(selected);
    return (
      <fieldset className="flex min-w-0 flex-col gap-3 rounded-xl border border-line-strong p-3">
        <legend className="sr-only">Capacités de {agent.name}</legend>
        <h4 ref={choiceTitle} tabIndex={-1} className="text-sm font-bold outline-none">
          Choisir ce que {agent.name} pourra faire
        </h4>
        <ul className="flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.capability}>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line-strong p-3 has-checked:border-accent has-checked:bg-accent/10 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
                <input
                  type="checkbox"
                  checked={row.checked}
                  onChange={() =>
                    setSelected((current) => toggleCapability(current, row.capability))
                  }
                  className="size-5 shrink-0 accent-accent"
                />
                <span className="flex flex-1 flex-wrap items-center justify-between gap-2 text-sm">
                  <span>{row.label}</span>
                  <span className="rounded-full bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent">
                    {row.status}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {blocked && (
          <p id={`${uid}-blocked`} className="text-sm text-warning">
            {blocked}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-disabled={blocked !== null}
            aria-describedby={blocked ? `${uid}-blocked` : undefined}
            onClick={() => blocked === null && go("confirming")}
            className={primary}
          >
            Continuer
          </button>
          <button type="button" onClick={() => go("closed")} className={secondary}>
            Annuler
          </button>
        </div>
      </fieldset>
    );
  }

  const confirmation = restrictionConfirmation(agent.name);
  const rows = restrictionRows(agent, selected);
  return (
    <div
      role="group"
      aria-labelledby={`${uid}-confirm`}
      className="flex flex-col gap-3 rounded-xl border border-warning bg-warning/10 p-3"
    >
      <h4
        id={`${uid}-confirm`}
        ref={confirmTitle}
        tabIndex={-1}
        className="text-sm font-bold outline-none"
      >
        {confirmation.title}
      </h4>
      <ul className="flex flex-col gap-1 text-sm text-muted">
        {rows.map((row) => (
          <li key={row.capability}>
            {row.label} : {row.status}
          </li>
        ))}
      </ul>
      <ul className="list-disc pl-5 text-sm text-warning">
        {confirmation.consequences.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-disabled={pending}
          onClick={() => void confirm()}
          className={primary}
        >
          {pending ? "Restriction…" : restrictActionLabel(agent.name)}
        </button>
        <button
          type="button"
          aria-disabled={pending}
          onClick={() => !pending && go("choosing")}
          className={secondary}
        >
          Retour
        </button>
      </div>
    </div>
  );
}
