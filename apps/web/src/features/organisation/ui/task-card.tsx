"use client";

import { useId, type DragEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { GripIcon, MoreIcon } from "@/shared/ui/icons";
import { AgentDot } from "./agent-dot";
import { ClaudeLoginBox } from "./claude-login-invitation";
import { CreatedByBadge, CreatedTasksDisclosure } from "./agent-origin";
import type { CardView, LineTone } from "./task-board-view";

const LINE_STYLES: Record<LineTone, string> = {
  live: "bg-[#ECFDF5] text-[#065F46]",
  waiting: "bg-[#FEF3C7] text-[#78350F]",
  alert: "bg-[#FEF2F2] text-[#991B1B]",
  info: "px-0 text-[#4338CA]",
  warning: "px-0 text-[#B45309]",
};

const button =
  "min-h-11 rounded-lg px-3 py-1.5 text-xs font-extrabold disabled:cursor-not-allowed disabled:opacity-50 " +
  FOCUS_RING;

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
      className={`flex flex-col gap-2 rounded-[14px] border border-[#ECE9E2] bg-white p-3 shadow-[0_1px_2px_rgba(28,27,34,0.06)] ${FOCUS_RING} ${
        card.dimmed ? "opacity-85" : ""
      } ${dragging ? "opacity-40" : ""} ${card.draggable && !busy ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <div className="flex items-start gap-2">
        <span aria-hidden="true" className="mt-0.5 text-[#8A8794]">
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
            className={`-mt-2.5 -mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-[#4B4A55] enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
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
          className={`-mt-1 min-h-11 self-start rounded-lg px-1 text-left text-xs font-bold text-[#4338CA] underline enabled:hover:bg-[#EEF2FF] disabled:opacity-50 ${FOCUS_RING}`}
        >
          {card.routine.label}
        </button>
      )}

      {card.createdBy && <CreatedByBadge label={card.createdBy} />}
      {card.startedBy && <CreatedByBadge label={card.startedBy} />}

      {card.line && (
        <p
          className={`flex items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-xs ${LINE_STYLES[card.line.tone]}`}
        >
          {card.line.tone === "live" && (
            <span
              aria-hidden="true"
              className="size-1.5 shrink-0 rounded-full bg-[#10B981] motion-safe:animate-pulse"
            />
          )}
          <span className="min-w-0 break-words">{card.line.text}</span>
        </p>
      )}

      {card.needsClaudeLogin && (
        <ClaudeLoginBox
          className="flex flex-col items-start gap-2 rounded-xl bg-[#FEF3C7] p-3.5"
          describedBy={titleId}
        />
      )}

      {card.unavailableTools.length > 0 && (
        <div role="note" className="rounded-[10px] bg-[#FEF3C7] px-2 py-1.5 text-xs text-[#78350F]">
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
          className={`flex items-start gap-1.5 rounded-[10px] px-2 py-1.5 text-xs ${LINE_STYLES[card.workflow.tone]}`}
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
          className={`${button} border border-[#C7D2FE] bg-white text-[#3730A3] enabled:hover:bg-[#EEF2FF]`}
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
          className={`${button} border border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3] enabled:hover:bg-[#E0E7FF]`}
        >
          <span aria-hidden="true">★ </span>
          {card.ceo.action.label}
        </button>
      )}

      {card.createdTasks.length > 0 && <CreatedTasksDisclosure items={card.createdTasks} />}

      {card.decision && (
        <details className="rounded-[10px] bg-[#F5F3EF] px-2 py-1 text-xs text-[#34333D]">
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
          className={`${button} bg-[#F59E0B] text-[#1C1B22] enabled:hover:bg-[#D97706]`}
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
          className={`${button} border border-[#FCA5A5] bg-white text-[#991B1B] enabled:hover:bg-[#FEF2F2]`}
        >
          Relancer
        </button>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        {card.officeName && (
          <span className="min-w-0 shrink truncate rounded-md bg-[#F5F3EF] px-2 py-0.5 text-[11px] font-bold text-[#34333D]">
            {card.officeName}
          </span>
        )}
        {actions.assign && (
          <button
            type="button"
            data-focus-key={`assign:${card.id}`}
            aria-haspopup="dialog"
            aria-label={`Confier à… (« ${card.title} »)`}
            disabled={busy}
            onClick={(event) => onAssign(event.currentTarget)}
            className={`${button} ml-auto shrink-0 border border-[#C7D2FE] bg-[#EEF2FF] px-2.5 whitespace-nowrap text-[#3730A3] enabled:hover:bg-[#E0E7FF]`}
          >
            Confier à…
          </button>
        )}
        {card.agent && !card.doneAt && (
          <span className="ml-auto flex min-w-0 shrink-[2] items-center gap-1.5 text-xs text-[#4B4A55]">
            <AgentDot
              initial={card.agent.initial}
              color={card.agent.color}
              background={card.agent.background}
              size="sm"
            />
            <span className="truncate">{card.agent.name}</span>
          </span>
        )}
        {card.doneAt && (
          <span className="ml-auto shrink-0 text-xs font-bold text-[#166534]">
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
          className={`${button} self-start bg-transparent px-1 text-[#4338CA] underline enabled:hover:bg-[#EEF2FF]`}
        >
          Confier à un workflow…
        </button>
      )}

      {actions.unassign && (
        <button
          type="button"
          data-focus-key={`unassign:${card.id}`}
          aria-label={`Retirer l'agent de « ${card.title} »`}
          disabled={busy}
          onClick={onUnassign}
          className={`${button} self-start bg-transparent px-1 text-[#4338CA] underline enabled:hover:bg-[#EEF2FF]`}
        >
          Retirer l&apos;agent
        </button>
      )}
    </article>
  );
}
