"use client";

import { CARD } from "@/shared/ui/surface";
import { BUTTON } from "@/shared/ui/button";
import { useRef, useState } from "react";
import { PlusIcon } from "@/shared/ui/icons";
import type { RoutineListing } from "../application/routine-api";
import { useOrganisation } from "./organisation-provider";
import { RoutineEditorDialog } from "./routine-editor-dialog";
import { RoutineHistoryDialog } from "./routine-history-dialog";
import {
  KEEP_LABEL,
  RETRY_LABEL,
  RETRYING_ANNOUNCEMENT,
  RETRYING_LABEL,
  retryFailure,
  retrySuccess,
  STOP_LABEL,
  stopConfirmation,
  stopFailure,
  stopSuccess,
} from "./routine-blocked-view";
import {
  COMPUTER_NOTICE,
  EMPTY_ROUTINES,
  ROUTINES_BACK_LABEL,
  routineCards,
  type ResultTone,
  type RoutineCardView,
} from "./routine-list-view";
import { routineFailureMessage } from "./routine-save";
import { TaskConfirmDialog } from "./task-confirm-dialog";
import { ToolSwitch } from "./tool-switch";
import { useRoutines } from "./use-routines";

const outlined = BUTTON.secondary;

const TONES: Record<ResultTone, string> = {
  good: "bg-success/10 text-success",
  waiting: "bg-warning/10 text-warning",
  warning: "bg-warning/10 text-warning",
  bad: "bg-danger/10 text-danger",
};

type Dialog =
  | { kind: "editor"; editing: RoutineListing | null }
  | { kind: "history"; routine: RoutineListing }
  | { kind: "delete"; routine: RoutineListing }
  | { kind: "stop"; routine: RoutineListing; card: RoutineCardView }
  | null;

/**
 * Fenêtre « Routines » (#122) : la liste (résumé, « vers 8:00 », prochaine exécution, dernier résultat,
 * coût), l'interrupteur actif / en pause, la création et la modification avec aperçu, l'historique et
 * la suppression. Dit clairement que les routines s'exécutent sur l'ordinateur.
 * `openRoutineId` : ouvre d'emblée cette routine (lien depuis la carte d'une tâche).
 */
export function RoutinesWindow({
  openRoutineId = null,
  onOpenTasks,
  onOpenTask,
  onOpenWorkflows,
}: {
  openRoutineId?: string | null;
  onOpenTasks?: () => void;
  /** « Voir la tâche » d'une ligne de l'historique : ouvre le tableau sur sa carte. */
  onOpenTask?: (taskId: string) => void;
  onOpenWorkflows?: () => void;
}) {
  const {
    state,
    names,
    agents,
    allAgents,
    allGroups,
    catalogue,
    retryCatalogue,
    timeZone,
    contextFor,
    save,
    setActive,
    remove,
    runNow,
    actOnBlocked,
    history,
    runOf,
    retry,
  } = useRoutines();
  const { offices, focusedOfficeId } = useOrganisation();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** La routine dont « Relancer » est en cours, et le dernier échec d'une action sur une routine bloquée. */
  const [retrying, setRetrying] = useState<string | null>(null);
  const [blockedError, setBlockedError] = useState<{ id: string; message: string } | null>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [closedLink, setClosedLink] = useState<string | null>(null);

  const routines = state.status === "ready" ? state.routines : [];
  const now = state.status === "ready" ? state.now : 0;

  // Lien depuis une tâche : la routine s'ouvre dès qu'elle est chargée, jusqu'à la fermeture de la fenêtre.
  const linked =
    openRoutineId && state.status === "ready" && closedLink !== openRoutineId
      ? (state.routines.find((routine) => routine.id === openRoutineId) ?? null)
      : null;
  const shown: Dialog = dialog ?? (linked ? { kind: "editor", editing: linked } : null);

  const open = (next: Dialog, trigger: HTMLElement | null) => {
    opener.current = trigger;
    setNotice(null);
    setDeleteError(null);
    setStopError(null);
    setDialog(next);
  };
  const close = () => {
    setDialog(null);
    setClosedLink(openRoutineId);
    queueMicrotask(() => {
      const target = opener.current?.isConnected ? opener.current : createButton.current;
      target?.focus();
    });
  };

  const cards = routineCards(routines, names, now);
  const find = (id: string) => routines.find((routine) => routine.id === id) ?? null;
  const defaultOfficeId =
    offices.find((office) => office.id === focusedOfficeId && office.kind !== "ceo")?.id ??
    offices.find((office) => office.kind !== "ceo")?.id ??
    "";

  const toggle = async (card: RoutineCardView, active: boolean) => {
    const routine = find(card.id);
    if (!routine) return;
    setBusy(true);
    setNotice(null);
    const done = await setActive(routine, active);
    setBusy(false);
    if (!done.ok) setNotice(done.error);
    else setInfo(active ? `« ${card.title} » est reprise.` : `« ${card.title} » est en pause.`);
  };

  const confirmDelete = async (routine: RoutineListing) => {
    setBusy(true);
    const removed = await remove(routine.id);
    setBusy(false);
    if (!removed.ok) return setDeleteError(removed.error);
    close();
    setInfo(`« ${routine.title} » est supprimée. Ses tâches restent dans le tableau.`);
  };

  const retryBlocked = async (card: RoutineCardView) => {
    if (!card.blocked) return;
    setRetrying(card.id);
    setBlockedError(null);
    setInfo(null);
    const done = await actOnBlocked(card.blocked.taskId, "retry");
    setRetrying(null);
    if (!done.ok) return setBlockedError({ id: card.id, message: retryFailure(done.error) });
    setInfo(retrySuccess(card.blocked.stepName));
  };

  const confirmStop = async (routine: RoutineListing, card: RoutineCardView) => {
    if (!card.blocked) return;
    setBusy(true);
    setStopError(null);
    const done = await actOnBlocked(card.blocked.taskId, "stop");
    setBusy(false);
    if (!done.ok) return setStopError(stopFailure(done.error));
    close();
    setInfo(stopSuccess(routine.title));
  };

  const lastChip = (card: RoutineCardView) =>
    card.lastShort ? (
      <span
        className={`inline-block rounded-lg px-2 py-0.5 text-xs font-bold ${TONES[card.lastShort.tone]}`}
      >
        {card.lastShort.text}
      </span>
    ) : (
      <span>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Aucun résultat</span>
      </span>
    );

  /** Le bandeau « Bloquée » : étape en échec, motif, conséquence, et les deux actions (Relancer d'abord). */
  const blockedPanel = (card: RoutineCardView) => {
    const { blocked } = card;
    if (!blocked) return null;
    const isRetrying = retrying === card.id;
    const error = blockedError?.id === card.id ? blockedError.message : null;
    return (
      <div
        aria-busy={isRetrying}
        className="flex flex-col gap-2 rounded-xl border border-warning bg-warning/10 px-3 py-2 text-sm text-warning"
      >
        <p className="font-bold">
          {blocked.badge} <span className="font-normal">{blocked.stepLine}</span>
        </p>
        {blocked.reasonLine && <p className="break-words">{blocked.reasonLine}</p>}
        {blocked.fullReason && (
          <details>
            <summary className={BUTTON.secondary}>Voir tout</summary>
            <p className="break-words whitespace-pre-wrap">{blocked.fullReason}</p>
          </details>
        )}
        <p>{blocked.hint}</p>
        {isRetrying && (
          <p role="status" className="font-bold">
            <span aria-hidden="true">{RETRYING_LABEL}</span>
            <span className="sr-only">{RETRYING_ANNOUNCEMENT}</span>
          </p>
        )}
        {error && (
          <p role="alert" className="rounded-lg bg-danger/10 px-2 py-1 font-medium text-danger">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2 max-sm:flex-col">
          <button
            type="button"
            disabled={busy || isRetrying}
            aria-label={blocked.labels.retry}
            onClick={() => void retryBlocked(card)}
            className={BUTTON.primary}
          >
            {isRetrying ? RETRYING_LABEL : error ? "Réessayer" : RETRY_LABEL}
          </button>
          <button
            type="button"
            disabled={busy || isRetrying}
            aria-label={blocked.labels.stop}
            onClick={(event) => {
              const routine = find(card.id);
              if (routine) open({ kind: "stop", routine, card }, event.currentTarget);
            }}
            className={BUTTON.danger}
          >
            {STOP_LABEL}
          </button>
        </div>
      </div>
    );
  };

  const rowActions = (card: RoutineCardView) => (
    <div className="flex flex-wrap justify-end gap-2">
      <button
        type="button"
        disabled={busy}
        aria-label={card.labels.edit}
        onClick={(event) => open({ kind: "editor", editing: find(card.id) }, event.currentTarget)}
        className={outlined}
      >
        Modifier
      </button>
      <button
        type="button"
        disabled={busy}
        aria-label={card.labels.history}
        onClick={(event) => {
          const routine = find(card.id);
          if (routine) open({ kind: "history", routine }, event.currentTarget);
        }}
        className={BUTTON.discrete}
      >
        Historique
      </button>
    </div>
  );

  const activeSwitch = (card: RoutineCardView) => (
    <ToolSwitch
      checked={card.active}
      label={card.labels.switch}
      disabled={busy}
      onChange={(next) => void toggle(card, next)}
    />
  );

  /** Une carte par routine (maquette). */
  const renderCard = (card: RoutineCardView) => (
    <li
      key={card.id}
      className={`${CARD} flex flex-col gap-2 ${card.blocked ? "border-danger" : ""}`}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold break-words">
            <span aria-hidden="true">↻ </span>
            {card.title}
          </h3>
          <p className="text-xs text-muted">{card.officeLine}</p>
          <p className="mt-1 text-sm font-semibold">
            {card.summary}
            {card.approximateTime && (
              <span className="font-normal text-muted"> · {card.approximateTime}</span>
            )}
          </p>
        </div>
        <div className="-mt-1 flex shrink-0 items-center gap-1 text-sm font-bold">
          <span aria-hidden="true">Active</span>
          {activeSwitch(card)}
        </div>
      </div>
      <p className="text-sm text-ink">{card.assignee}</p>
      <p className="text-sm">{card.nextRun}</p>
      <p className="text-sm">{lastChip(card)}</p>
      {card.missingWorkflow && (
        <p className="rounded-xl border border-danger bg-danger/10 px-3 py-2 text-sm font-medium text-danger">
          <span aria-hidden="true">⚠ </span>
          {card.missingWorkflow}
        </p>
      )}
      {blockedPanel(card)}
      <p className="text-xs text-muted">{card.cost.text}</p>
      {card.cost.alert && (
        <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
          {card.cost.alert}
        </p>
      )}
      <ul className="flex flex-wrap gap-x-3 text-xs text-muted">
        {card.details.map((detail) => (
          <li key={detail}>{detail}</li>
        ))}
      </ul>
      {rowActions(card)}
    </li>
  );

  return (
    <section aria-label="Routines" className="flex flex-col gap-4 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onOpenTasks ? (
          <button type="button" onClick={onOpenTasks} className={outlined}>
            {ROUTINES_BACK_LABEL}
          </button>
        ) : (
          <span />
        )}
        <button
          ref={createButton}
          type="button"
          disabled={state.status !== "ready" || defaultOfficeId === ""}
          onClick={(event) => open({ kind: "editor", editing: null }, event.currentTarget)}
          className={`${BUTTON.primary} max-sm:w-full max-sm:justify-center`}
        >
          <PlusIcon className="size-4" />
          Nouvelle routine
        </button>
      </div>

      <p role="status" className={info ? "text-sm font-medium text-success" : "sr-only"}>
        {info}
      </p>
      {notice && (
        <p
          role="alert"
          className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
        >
          {notice}
        </p>
      )}

      {state.status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement des routines…
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className="text-sm">
          <p className="font-medium text-warning">
            Les routines n&apos;ont pas pu être chargées. {routineFailureMessage(state.failure)}
          </p>
          <button type="button" onClick={retry} className={`mt-2 ${outlined}`}>
            Réessayer
          </button>
        </div>
      )}
      {state.status === "ready" &&
        (cards.length === 0 ? (
          <p className="text-sm text-muted">{EMPTY_ROUTINES}</p>
        ) : (
          <ul aria-label="Mes routines" className="flex flex-col gap-3">
            {cards.map(renderCard)}
          </ul>
        ))}

      <p role="note" className="rounded-xl bg-accent/10 px-3 py-2 text-sm text-accent">
        <span aria-hidden="true">💻 </span>
        {COMPUTER_NOTICE}
      </p>

      {shown?.kind === "editor" && (
        <RoutineEditorDialog
          editing={shown.editing}
          agents={agents}
          catalogue={catalogue}
          onRetryCatalogue={retryCatalogue}
          onOpenWorkflows={onOpenWorkflows}
          offices={offices}
          timeZone={timeZone}
          defaultOfficeId={defaultOfficeId}
          contextFor={contextFor}
          onSave={save}
          onDelete={(routine) => open({ kind: "delete", routine }, opener.current)}
          onRunNow={async (routine) => {
            const ran = await runNow(routine.id);
            return ran.ok
              ? {
                  ok: true,
                  value: "Une exécution est lancée : retrouvez la tâche dans le tableau.",
                }
              : ran;
          }}
          onClose={close}
        />
      )}
      {shown?.kind === "history" && (
        <RoutineHistoryDialog
          routine={shown.routine}
          upcoming={cards.find((card) => card.id === shown.routine.id)?.upcoming ?? null}
          agents={allAgents}
          groups={allGroups}
          history={history}
          runOf={runOf}
          onAct={actOnBlocked}
          onOpenTask={onOpenTask}
          onClose={close}
        />
      )}
      {shown?.kind === "delete" && (
        <TaskConfirmDialog
          title={`Supprimer « ${shown.routine.title} » ?`}
          body="La routine ne s'exécutera plus. Les tâches qu'elle a déjà créées restent dans le tableau."
          keepLabel="Garder"
          confirmLabel="Supprimer"
          pending={busy}
          error={deleteError}
          onConfirm={() => void confirmDelete(shown.routine)}
          onClose={close}
        />
      )}
      {shown?.kind === "stop" && (
        <TaskConfirmDialog
          {...stopConfirmation(shown.routine.title, shown.card.upcoming)}
          keepLabel={KEEP_LABEL}
          confirmLabel={STOP_LABEL}
          pending={busy}
          error={stopError}
          onConfirm={() => void confirmStop(shown.routine, shown.card)}
          onClose={close}
        />
      )}
    </section>
  );
}
