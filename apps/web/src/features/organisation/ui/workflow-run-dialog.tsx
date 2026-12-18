"use client";

import { useId, useRef } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { Office } from "../domain/office";
import type { WorkflowRunView } from "../application/workflow-run-api";
import { StartedByNote } from "./agent-origin";
import { WorkflowHistory } from "./workflow-history";
import { runActions, runCardLine, runHistory } from "./workflow-run-view";

/**
 * Suivi d'un workflow (fenêtre de la tâche) : l'étape en cours, son agent et le tour de correction,
 * l'historique des étapes avec les verdicts et les remarques des relecteurs, et les actions « Relancer
 * l'étape » (en pause) et « Arrêter le workflow » (désactivé pendant une session, avec la raison). Le
 * refus du serveur s'affiche en bas.
 */
export function WorkflowRunDialog({
  title,
  run,
  startedBy = null,
  agents,
  office,
  pending,
  error,
  onRetry,
  onStop,
  onClose,
}: {
  title: string;
  run: WorkflowRunView;
  /** « Workflow lancé par Ada » (#213) ; `null` : lancé par l'utilisateur. */
  startedBy?: string | null;
  agents: readonly { readonly id: string; readonly name: string }[];
  /** Bureau de la tâche : sans projet, l'étape en attente le dit (#138). */
  office?: Pick<Office, "workingDirectory">;
  pending: boolean;
  error: string | null;
  /** Résolu quand la relance est finie : le focus revient alors sur l'état (le bouton était désactivé). */
  onRetry: () => Promise<void>;
  onStop: () => void;
  onClose: () => void;
}) {
  const uid = useId();
  const status = useRef<HTMLParagraphElement>(null);
  const retry = async () => {
    await onRetry();
    status.current?.focus();
  };
  const line = runCardLine(run, agents, office);
  const actions = runActions(run);

  return (
    <SubDialog
      title={`Workflow de « ${title} »`}
      onClose={onClose}
      closeBlocked={pending}
      initialFocus="[data-autofocus]"
      width="38rem"
    >
      <div className="flex flex-col gap-3">
        {startedBy && <StartedByNote label={startedBy} />}
        {/* Annonce chaque changement d'étape, sans recharger la page. */}
        <p
          ref={status}
          role="status"
          data-autofocus=""
          tabIndex={-1}
          className="rounded-xl bg-[#F5F3EF] px-3 py-2 text-sm font-medium outline-none"
        >
          {line
            ? line.text
            : (run.stopMessage ??
              (run.status === "completed"
                ? "Le workflow est terminé : le résultat est à valider."
                : "Le workflow est arrêté."))}
        </p>
        {!line && (
          <p className="text-sm text-[#4B4A55]">
            Le résultat est prêt : ouvrez « Voir le résultat » sur la carte de la tâche.
          </p>
        )}

        <h3 id={`${uid}-history`} className="text-sm font-bold">
          Étapes du workflow
        </h3>
        <div
          role="region"
          aria-labelledby={`${uid}-history`}
          tabIndex={0}
          className={`max-h-[50vh] overflow-y-auto rounded-xl pr-1 ${FOCUS_RING}`}
        >
          <WorkflowHistory items={runHistory(run, agents)} labelledBy={`${uid}-history`} />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
          >
            {error}
          </p>
        )}

        {(actions.retry || actions.stop !== "hidden") && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E6E3DC] pt-3">
            {actions.stopHint && (
              <p id={`${uid}-stop-hint`} className="mr-auto text-xs text-[#4B4A55]">
                {actions.stopHint}
              </p>
            )}
            {actions.retry && (
              <button
                type="button"
                disabled={pending}
                onClick={() => void retry()}
                className={`min-h-11 rounded-xl bg-[#4F46E5] px-5 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
              >
                Relancer l&apos;étape
              </button>
            )}
            {actions.stop !== "hidden" && (
              <button
                type="button"
                disabled={pending || actions.stop === "disabled"}
                aria-describedby={actions.stopHint ? `${uid}-stop-hint` : undefined}
                onClick={onStop}
                className={`min-h-11 rounded-xl border border-[#FCA5A5] bg-white px-5 text-sm font-extrabold text-[#991B1B] enabled:hover:bg-[#FEF2F2] disabled:opacity-50 ${FOCUS_RING}`}
              >
                Arrêter le workflow
              </button>
            )}
          </div>
        )}
      </div>
    </SubDialog>
  );
}
