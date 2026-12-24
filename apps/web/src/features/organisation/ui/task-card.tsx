"use client";

import { useId, type DragEvent } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { GripIcon, MoreIcon } from "@/shared/ui/icons";
import { AgentDot } from "./agent-dot";
import { ClaudeLoginBox } from "./claude-login-invitation";
import { CreatedByBadge, CreatedTasksDisclosure } from "./agent-origin";
import type { CardView, LineTone } from "./task-board-view";

const LINE_STYLES: Record<LineTone, string> = {
  live: "text-success",
  waiting: "text-warning",
  alert: "text-danger",
  info: "text-accent",
  warning: "text-warning",
};

/**
 * Une carte du tableau : titre, ligne d'état (activité en direct, attente, échec), bureau et agent, et
 * ses actions. Focusable ; glissable depuis le Backlog et À faire (la poignée est décorative : le
 * clavier passe par « Confier à… »).
 */
export function TaskCard({
  card,
  dragging,
  busy,
  onDragStart,
  onDragEnd,
  onAssign,
  onUnassign,
  onRetry,
  onViewResult,
  onCeo,
  onUseWorkflow,
  onViewWorkflow,
  onOpenRoutine,
  onOpenMenu,
  onAnswerQuestion,
}: {
  card: CardView;
  dragging: boolean;
  busy: boolean;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onAssign: (button: HTMLElement) => void;
  onUnassign: () => void;
  onRetry: () => void;
  onViewResult: () => void;
  onCeo: () => void;
  onUseWorkflow: (button: HTMLElement) => void;
  onViewWorkflow: (button: HTMLElement) => void;
  /** Ouvre la routine qui a créé la tâche (#122). */
  onOpenRoutine: (routineId: string) => void;
  onOpenMenu: (button: HTMLElement) => void;
  /** Ouvre le panneau de l'agent, où la réponse à sa question s'écrit (#260). */
  onAnswerQuestion: (agentId: string) => void;
}) {
  const titleId = useId();
  const { actions } = card;
  const hasMenu = actions.edit || actions.remove || actions.reset;
  return (
    <article
      tabIndex={0}
      aria-labelledby={titleId}
      data-card={card.id}
      draggable={card.draggable && !busy}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={`flex flex-col gap-2 rounded-xl border bg-surface2 p-3 ${FOCUS_RING} ${actions.viewResult ? "border-warning" : "border-line"} ${
        card.dimmed ? "opacity-85" : ""
      } ${dragging ? "opacity-40" : ""} ${card.draggable && !busy ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="mt-0.5 text-muted">
          <GripIcon />
        </span>
        <strong id={titleId} className="min-w-0 flex-1 text-sm leading-snug break-words">
          {card.routine && <span aria-hidden="true">↻ </span>}
          {card.title}
        </strong>
        {hasMenu && (
          <button
            type="button"
            data-focus-key={`menu:${card.id}`}
            aria-label={`Plus d'actions pour « ${card.title} »`}
            aria-haspopup="menu"
            disabled={busy}
            onClick={(event) => onOpenMenu(event.currentTarget)}
            className={`-mt-2.5 -mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted enabled:hover:bg-surface2 disabled:opacity-50 ${FOCUS_RING}`}
          >
            <MoreIcon className="size-5" />
          </button>
        )}
      </div>

      {card.routine && (
        <button
          type="button"
          data-focus-key={`routine:${card.id}`}
          aria-label={`${card.routine.label} (voir la routine)`}
          disabled={busy}
          onClick={() => card.routine && onOpenRoutine(card.routine.routineId)}
          className={`-mt-1 min-h-11 self-start rounded-xl px-1 text-left text-xs font-bold text-accent underline enabled:hover:bg-accent/10 disabled:opacity-50 ${FOCUS_RING}`}
        >
          {card.routine.label}
        </button>
      )}

      {card.createdBy && <CreatedByBadge label={card.createdBy} />}
      {card.startedBy && <CreatedByBadge label={card.startedBy} />}

      {card.line && (
        <p
          className={`flex items-center gap-1.5 py-1 text-xs font-medium ${LINE_STYLES[card.line.tone]}`}
        >
          {card.line.tone === "live" && (
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-success motion-safe:animate-pulse"
            />
          )}
          <span className="min-w-0 break-words">{card.line.text}</span>
        </p>
      )}

      {/* Région vocale toujours montée : une question qui arrive est annoncée (#328). */}
      <div role="status" className={card.question ? undefined : "sr-only"}>
        {card.question && (
          <div className="flex flex-col gap-1 rounded-xl border border-warning bg-warning/10 px-3 py-2 text-sm">
            <p className="font-bold text-warning">
              <span aria-hidden="true">✋ </span>
              {card.question.title}
            </p>
            <p className="break-words whitespace-pre-wrap text-ink">{card.question.text}</p>
          </div>
        )}
      </div>
      {card.question && (
        <button
          type="button"
          data-focus-key={`answer:${card.id}`}
          aria-label={`Répondre à la question sur « ${card.title} »`}
          disabled={busy}
          onClick={() => card.question && onAnswerQuestion(card.question.agentId)}
          className={`${BUTTON.primary} self-end`}
        >
          Répondre
        </button>
      )}

      {card.needsClaudeLogin && (
        <ClaudeLoginBox
          className="flex flex-col items-start gap-2 rounded-xl bg-warning/10 p-3.5"
          describedBy={titleId}
        />
      )}

      {card.unavailableTools.length > 0 && (
        <div role="note" className="rounded-lg bg-warning/10 px-2 py-1.5 text-xs text-warning">
          <p className="font-semibold">Outils indisponibles pour cette tâche</p>
          <ul className="list-disc pl-4">
            {card.unavailableTools.map((tool) => (
              <li key={tool.toolId} className="break-words">
                {tool.name} : {tool.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {card.workflow && (
        <p
          className={`flex items-start gap-1.5 py-1 text-xs font-medium ${LINE_STYLES[card.workflow.tone]}`}
        >
          <span aria-hidden="true">⛓</span>
          <span className="min-w-0 break-words">{card.workflow.text}</span>
        </p>
      )}

      {actions.viewWorkflow && (
        <button
          type="button"
          data-focus-key={`workflow-run:${card.id}`}
          aria-haspopup="dialog"
          aria-label={`Suivre le workflow de « ${card.title} »`}
          disabled={busy}
          onClick={(event) => onViewWorkflow(event.currentTarget)}
          className={`${BUTTON.secondary} self-end`}
        >
          Suivre le workflow
        </button>
      )}

      {card.ceo.action && (
        <button
          type="button"
          data-focus-key={`ceo:${card.id}`}
          aria-haspopup="dialog"
          aria-label={`${card.ceo.action.label} (« ${card.title} »)`}
          disabled={busy}
          onClick={onCeo}
          className={BUTTON.secondary}
        >
          <span aria-hidden="true">★ </span>
          {card.ceo.action.label}
        </button>
      )}

      {card.createdTasks.length > 0 && <CreatedTasksDisclosure items={card.createdTasks} />}

      {card.decision && (
        <details className="rounded-lg bg-night px-2 py-1 text-xs text-ink">
          <summary className={`min-h-6 cursor-pointer font-bold ${FOCUS_RING}`}>
            {card.decision.headline}
          </summary>
          {card.decision.reason && (
            <p className="mt-1 break-words whitespace-pre-wrap">{card.decision.reason}</p>
          )}
          {card.decision.prompt && (
            <p className="mt-1 break-words whitespace-pre-wrap">
              <span className="font-bold">Consigne reformulée : </span>
              {card.decision.prompt}
            </p>
          )}
        </details>
      )}

      {actions.viewResult && (
        <button
          type="button"
          data-focus-key={`result:${card.id}`}
          aria-label={`Voir le résultat de « ${card.title} »`}
          disabled={busy}
          onClick={onViewResult}
          className={`${BUTTON.primary} self-end`}
        >
          Voir le résultat
        </button>
      )}

      {actions.retry && (
        <button
          type="button"
          aria-label={`Relancer « ${card.title} »`}
          disabled={busy}
          onClick={onRetry}
          className={`${BUTTON.secondary} self-end text-danger`}
        >
          Relancer
        </button>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        {card.officeName && (
          <span className="min-w-0 shrink truncate text-[13px] text-muted">{card.officeName}</span>
        )}
        {actions.assign && (
          <button
            type="button"
            data-focus-key={`assign:${card.id}`}
            aria-haspopup="dialog"
            aria-label={`Confier à… (« ${card.title} »)`}
            disabled={busy}
            onClick={(event) => onAssign(event.currentTarget)}
            className={`${BUTTON.secondary} order-last ml-auto shrink-0 whitespace-nowrap`}
          >
            Confier à…
          </button>
        )}
        {card.assignee && !card.doneAt && (
          <span className="ml-auto flex min-w-0 shrink-[2] items-center gap-1.5 text-xs text-muted">
            {card.agent && (
              <AgentDot
                initial={card.agent.initial}
                color={card.agent.color}
                background={card.agent.background}
                size="sm"
              />
            )}
            <span className="min-w-0 break-words">{card.assignee}</span>
          </span>
        )}
        {card.doneAt && (
          <span className="ml-auto shrink-0 text-xs font-bold text-success">
            <span aria-hidden="true">✓ </span>
            <span className="sr-only">Terminé à </span>
            {card.doneAt}
          </span>
        )}
      </div>

      {actions.useWorkflow && (
        <button
          type="button"
          data-focus-key={`workflow-launch:${card.id}`}
          aria-haspopup="dialog"
          aria-label={`Confier à un workflow… (« ${card.title} »)`}
          disabled={busy}
          onClick={(event) => onUseWorkflow(event.currentTarget)}
          className={`${BUTTON.discrete} self-end`}
        >
          Confier à un workflow…
        </button>
      )}

      {actions.unassign && (
        <button
          type="button"
          data-focus-key={`unassign:${card.id}`}
          aria-label={`${card.unassignLabel} de « ${card.title} »`}
          disabled={busy}
          onClick={onUnassign}
          className={`${BUTTON.discrete} self-end`}
        >
          {card.unassignLabel}
        </button>
      )}
    </article>
  );
}
