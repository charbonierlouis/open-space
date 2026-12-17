"use client";

import { useId, useState, type ReactNode } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import { AgentDot } from "./agent-dot";
import { RoutineLinkButton } from "./routine-link-button";
import { CreatedTasksList, TaskOriginNote } from "./agent-origin";
import type { CreatedTaskItem, TaskOriginView } from "./agent-origin-view";
import { DeliverableChips } from "./deliverable-chips";
import type { AgentChip } from "./task-board-view";
import { reviewDecision, TASK_FEEDBACK_MAX, type TaskResultView } from "./task-form-view";

const DEFAULT_LABELS = { approveLabel: "Valider", reworkLabel: "Redemander", note: null };

/**
 * Résultat d'une tâche à valider : qui l'a fait et quand, « Ce que X a fait » en texte brut (jamais
 * interprété comme HTML ou Markdown), un commentaire facultatif, « Redemander » ou « Valider ». Le refus
 * de l'API s'affiche en bas (`role="alert"`).
 */
export function TaskResultDialog({
  taskId,
  view,
  agent,
  pending,
  error,
  labels = DEFAULT_LABELS,
  history = null,
  routine = null,
  origin = null,
  createdTasks = [],
  onOpenSource,
  onOpenRoutine,
  onApprove,
  onRework,
  onClose,
}: {
  /** La tâche : ses livrables s'affichent en puces sous le résultat (#124). */
  taskId: string;
  view: TaskResultView;
  agent: AgentChip | null;
  pending: boolean;
  error: string | null;
  /** « Valider quand même » et le motif quand le workflow s'est arrêté pour trop de corrections (#75). */
  labels?: { approveLabel: string; reworkLabel: string; note: string | null };
  /** Étapes du workflow qui a produit ce résultat, verdicts et remarques des relecteurs compris. */
  history?: ReactNode;
  /** La routine qui a créé la tâche (#122) : lien vers elle. */
  routine?: { routineId: string; label: string } | null;
  onOpenRoutine?: (routineId: string) => void;
  /** Tâche créée par un agent (#212) : son origine, avec le lien vers la tâche source. */
  origin?: TaskOriginView | null;
  /** Tâches créées par un agent pendant cette tâche (#212). */
  createdTasks?: readonly CreatedTaskItem[];
  onOpenSource?: (taskId: string) => void;
  onApprove: () => void;
  onRework: (feedback: string) => void;
  onClose: () => void;
}) {
  const uid = useId();
  const [feedback, setFeedback] = useState("");
  const { count, approveDisabled, approveHint } = reviewDecision(feedback);

  return (
    <SubDialog
      title={view.title}
      onClose={onClose}
      closeBlocked={pending}
      initialFocus="[data-autofocus]"
      width="34rem"
    >
      <div className="flex flex-col gap-3">
        {routine && onOpenRoutine && (
          <RoutineLinkButton
            label={routine.label}
            onOpen={() => onOpenRoutine(routine.routineId)}
          />
        )}
        {origin && onOpenSource && <TaskOriginNote origin={origin} onOpenSource={onOpenSource} />}
        {createdTasks.length > 0 && (
          <section aria-labelledby={`${uid}-created`} className="flex flex-col gap-1">
            <h3 id={`${uid}-created`} className="text-sm font-bold">
              Tâches créées ({createdTasks.length})
            </h3>
            <CreatedTasksList items={createdTasks} labelledBy={`${uid}-created`} />
          </section>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-extrabold text-[#78350F]">
            À valider
          </span>
          <span className="flex items-center gap-2 text-sm text-[#4B4A55]">
            {agent && (
              <AgentDot
                initial={agent.initial}
                color={agent.color}
                background={agent.background}
                size="sm"
              />
            )}
            {view.byline}
          </span>
        </div>

        {labels.note && (
          <p
            role="note"
            className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-bold text-[#78350F]"
          >
            {labels.note}
          </p>
        )}

        <h3 id={`${uid}-result`} className="text-sm font-bold">
          {view.resultHeading}
        </h3>
        {/* Texte brut : React l'échappe, `whitespace-pre-wrap` garde les retours à la ligne. */}
        <div
          role="region"
          aria-labelledby={`${uid}-result`}
          tabIndex={0}
          data-autofocus=""
          className={`max-h-64 overflow-y-auto rounded-2xl border border-[#E6E3DC] bg-[#FAF9F6] px-4 py-3 text-sm leading-relaxed break-words whitespace-pre-wrap ${FOCUS_RING}`}
        >
          {view.text}
        </div>
        {view.truncatedNote && (
          <p className="text-sm font-medium text-[#92400E]">{view.truncatedNote}</p>
        )}

        <DeliverableChips taskId={taskId} />

        {history}

        <div>
          <label htmlFor={`${uid}-feedback`} className="mb-1 block text-sm font-bold">
            {view.commentLabel}
          </label>
          <textarea
            id={`${uid}-feedback`}
            value={feedback}
            rows={3}
            maxLength={TASK_FEEDBACK_MAX}
            onChange={(event) => setFeedback(event.target.value)}
            aria-describedby={`${uid}-count`}
            placeholder="Ex. : ajoute aussi le numéro SIRET"
            className={`min-h-20 w-full resize-y rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm ${FOCUS_RING}`}
          />
          <p
            id={`${uid}-count`}
            className={`mt-1 text-xs ${count.over ? "font-bold text-red-800" : "text-[#4B4A55]"}`}
          >
            {count.text}
          </p>
        </div>

        {approveHint && (
          <p id={`${uid}-hint`} className="text-sm font-medium text-[#92400E]">
            {approveHint}
          </p>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
          >
            {error}
          </p>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#E6E3DC] pt-3">
          <button
            type="button"
            disabled={pending}
            onClick={() => onRework(feedback)}
            className={`min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-5 text-sm font-extrabold enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
          >
            {labels.reworkLabel}
          </button>
          <button
            type="button"
            disabled={pending || approveDisabled}
            aria-describedby={approveHint ? `${uid}-hint` : undefined}
            onClick={onApprove}
            className={`min-h-11 rounded-xl bg-[#15803D] px-5 text-sm font-extrabold text-white enabled:hover:bg-[#166534] disabled:opacity-50 ${FOCUS_RING}`}
          >
            {labels.approveLabel}
          </button>
        </div>
      </div>
    </SubDialog>
  );
}
