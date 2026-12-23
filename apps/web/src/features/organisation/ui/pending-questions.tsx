"use client";

import { useEffect, useId, useState, type MouseEvent } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { PendingQuestionItem } from "../application/list-pending-questions";
import { ageLabel, pendingQuestionsLabel, questionExcerpt } from "./task-question-view";
import type { PendingQuestionsState } from "./use-pending-questions";

/** L'heure, rafraîchie chaque minute : ancienneté des questions en attente. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/**
 * Questions en attente de toute l'équipe (maquette Figma #262), en tête de « Mon équipe » : un bouton
 * avec le nombre (masqué à zéro), qui déplie la liste : agent, question, ancienneté.
 */
export function PendingQuestions({
  state,
  open,
  onToggle,
  onSelect,
  onRetry,
}: {
  state: PendingQuestionsState;
  open: boolean;
  onToggle: () => void;
  /** Ouvre le panneau de l'agent, où la réponse s'écrit. */
  onSelect: (item: PendingQuestionItem) => void;
  onRetry: () => void;
}) {
  const uid = useId();
  const now = useMinute();
  const count = state.status === "ready" ? state.questions.length : 0;

  return (
    <section aria-label="Questions des agents" className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${uid}-list`}
        onClick={onToggle}
        className={`${BUTTON.secondary} self-start`}
      >
        <span aria-hidden="true">✋</span>
        Questions
        {count > 0 && (
          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-warning px-1.5 text-xs font-bold text-night">
            {count}
          </span>
        )}
        {state.status === "ready" && (
          <span className="sr-only">{count > 0 ? "en attente" : ": aucune en attente"}</span>
        )}
      </button>
      <div id={`${uid}-list`} hidden={!open}>
        {state.status === "loading" && (
          <p role="status" className="rounded-xl bg-surface2 px-3 py-3 text-sm text-muted">
            Chargement des questions…
          </p>
        )}
        {state.status === "unavailable" && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-xl border border-danger bg-danger/10 px-3 py-2 text-sm text-danger"
          >
            Les questions n&apos;ont pas pu être chargées.
            <button type="button" onClick={onRetry} className={BUTTON.secondary}>
              Réessayer
            </button>
          </div>
        )}
        {state.status === "ready" && count === 0 && (
          <div className="rounded-xl border border-line bg-night px-4 py-4 text-center text-sm">
            <p className="font-bold">Aucune question en attente</p>
            <p className="mt-1 text-muted">
              Quand un agent aura besoin de vous, sa question apparaîtra ici.
            </p>
          </div>
        )}
        {state.status === "ready" && count > 0 && (
          <ul aria-label={pendingQuestionsLabel(count)} className="flex flex-col gap-2.5">
            {state.questions.map((item) => (
              <li key={item.taskId}>
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className={`flex min-h-11 w-full items-start justify-between gap-3 rounded-xl border border-line bg-night px-3 py-2.5 text-left text-sm hover:bg-surface2 ${FOCUS_RING}`}
                >
                  <span className="min-w-0">
                    <strong className="block break-words">{item.agentName}</strong>
                    <span className="block break-words text-muted">
                      {questionExcerpt(item.question)}
                    </span>
                  </span>
                  <span className="shrink-0 text-xs text-muted">{ageLabel(item.askedAt, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/**
 * Compteur visible depuis le bureau : absent sans question. La région vocale, elle, est toujours
 * montée, pour annoncer chaque changement du nombre.
 */
export function PendingQuestionsButton({
  state,
  onOpen,
}: {
  state: PendingQuestionsState;
  onOpen: (event: MouseEvent<HTMLElement>) => void;
}) {
  const count = state.status === "ready" ? state.questions.length : 0;
  return (
    <>
      <p role="status" className="sr-only">
        {count > 0 ? pendingQuestionsLabel(count) : ""}
      </p>
      {count > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onOpen}
          className={`pointer-events-auto flex h-12 items-center gap-2 rounded-[18px] bg-warning px-3 text-sm font-bold text-night lg:h-[52px] ${FOCUS_RING}`}
        >
          <span aria-hidden="true">✋</span>
          <span className="max-lg:sr-only">Questions</span>
          {count}
          <span className="sr-only">en attente</span>
        </button>
      )}
    </>
  );
}
