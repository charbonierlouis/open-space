"use client";

import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { Agent } from "../domain/agent";
import { dismissCopy, dismissEscape } from "./agent-sheet-view";
import type { TeamFocusRegistry } from "./team-focus";

/**
 * Confirmation du renvoi, dans le tiroir : dit ce qui se passe (poste libéré, historique conservé dans
 * le journal). « Garder X » est le choix sûr et reçoit le focus ; Échap y renonce (sans fermer le tiroir).
 * `failure` : le refus du serveur, expliqué en français (tâche en cours…).
 */
export function DismissConfirmation({
  agent,
  officeName,
  pending,
  failure,
  notice = null,
  onConfirm,
  onCancel,
  registry,
}: {
  agent: Agent;
  officeName: string | null;
  pending: boolean;
  failure: string | null;
  /** Routines supprimées avec l'agent (#122), à signaler avant de confirmer. */
  notice?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  registry: TeamFocusRegistry;
}) {
  const uid = useId();
  const copy = dismissCopy(agent, officeName);
  const keep = useRef<HTMLButtonElement>(null);

  // Refus du serveur : les boutons désactivés pendant l'envoi ont fait perdre le focus ; il revient au
  // choix sûr, le message (région d'alerte) est lu au même moment.
  useEffect(() => {
    if (!pending && failure) keep.current?.focus();
  }, [pending, failure]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    // Jamais de fermeture du tiroir ici ; renoncer au renvoi seulement s'il n'est pas déjà parti.
    const outcome = dismissEscape(pending);
    if (outcome.preventDefault) event.preventDefault();
    if (outcome.cancel) onCancel();
  };

  return (
    <section
      aria-labelledby={`${uid}-title`}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-4 px-6 pt-5 pb-6 max-sm:px-5"
    >
      <h2 id={`${uid}-title`} tabIndex={-1} className="pr-12 text-2xl font-bold outline-none">
        {copy.title}
      </h2>
      <p className="text-sm text-ink">{copy.body}</p>
      {notice && (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
          {notice}
        </p>
      )}
      {failure && (
        <p
          role="alert"
          className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
        >
          {failure}
        </p>
      )}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          ref={(element) => {
            keep.current = element;
            registry.keepButton(element);
          }}
          disabled={pending}
          onClick={onCancel}
          className={`min-h-12 rounded-2xl bg-accent/10 px-5 py-3 text-base font-bold text-accent hover:bg-accent/10 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          {copy.cancelLabel}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onConfirm}
          className={`min-h-12 rounded-2xl bg-danger px-5 py-3 text-base font-bold text-on-danger hover:bg-danger disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
        >
          {pending ? "Renvoi en cours…" : copy.confirmLabel}
        </button>
      </div>
    </section>
  );
}
