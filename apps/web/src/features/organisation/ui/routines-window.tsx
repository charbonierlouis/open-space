"use client";

import { useId, useRef, useState } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon } from "@/shared/ui/icons";
import type { RoutineListing } from "../application/routine-api";
import { useOrganisation } from "./organisation-provider";
import { RoutineEditorDialog } from "./routine-editor-dialog";
import { RoutineHistoryDialog } from "./routine-history-dialog";
import {
  COMPUTER_NOTICE,
  EMPTY_ROUTINES,
  routineCards,
  type ResultTone,
  type RoutineCardView,
} from "./routine-list-view";
import { routineFailureMessage } from "./routine-save";
import { TaskConfirmDialog } from "./task-confirm-dialog";
import { ToolSwitch } from "./tool-switch";
import { useRoutines } from "./use-routines";

const outlined = `min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-3 text-sm font-bold text-[#1C1B22] enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`;

const TONES: Record<ResultTone, string> = {
  good: "bg-[#ECFDF5] text-[#065F46]",
  waiting: "bg-[#FEF3C7] text-[#78350F]",
  warning: "bg-[#FEF3C7] text-[#78350F]",
  bad: "bg-[#FEF2F2] text-[#991B1B]",
};

type Dialog =
  | { kind: "editor"; editing: RoutineListing | null }
  | { kind: "history"; routine: RoutineListing }
  | { kind: "delete"; routine: RoutineListing }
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
}: {
  openRoutineId?: string | null;
  onOpenTasks?: () => void;
}) {
  const {
    state,
    names,
    agents,
    workflows,
    timeZone,
    contextFor,
    save,
    setActive,
    remove,
    runNow,
    history,
    retry,
  } = useRoutines();
  const { offices, focusedOfficeId } = useOrganisation();
  const uid = useId();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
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

  const run = async (routine: RoutineListing) => {
    setBusy(true);
    setNotice(null);
    const ran = await runNow(routine.id);
    setBusy(false);
    if (!ran.ok) return setNotice(ran.error);
    setInfo(`« ${routine.title} » est lancée une fois : retrouvez la tâche dans le tableau.`);
  };

  const confirmDelete = async (routine: RoutineListing) => {
    setBusy(true);
    const removed = await remove(routine.id);
    setBusy(false);
    if (!removed.ok) return setDeleteError(removed.error);
    close();
    setInfo(`« ${routine.title} » est supprimée. Ses tâches restent dans le tableau.`);
  };

  const renderCard = (card: RoutineCardView) => (
    <li
      key={card.id}
      className="flex flex-col gap-3 rounded-2xl border border-[#D4D4DE] bg-white p-4 max-sm:p-3"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-extrabold break-words">
            <span aria-hidden="true">↻ </span>
            {card.title}
            {!card.active && (
              <span className="ml-2 rounded-full bg-zinc-200 px-2 py-0.5 align-middle text-xs font-bold text-[#34333D]">
                En pause
              </span>
            )}
          </h3>
          <p className="mt-1 text-sm font-semibold">
            {card.summary}
            {card.approximateTime && (
              <span className="font-normal text-[#4B4A55]"> · {card.approximateTime}</span>
            )}
          </p>
        </div>
        <div className="-mt-1 flex shrink-0 items-center gap-1 text-sm font-bold">
          <span aria-hidden="true">Active</span>
          <ToolSwitch
            checked={card.active}
            label={card.labels.switch}
            disabled={busy}
            onChange={(next) => void toggle(card, next)}
          />
        </div>
      </div>

      <p className="text-sm text-[#34333D]">
        {card.assignee}
        {card.officeName && <span> · {card.officeName}</span>}
      </p>
      <p className="text-sm">{card.nextRun}</p>
      <p
        className={`rounded-[10px] text-xs ${
          card.lastResult ? `px-2 py-1.5 ${TONES[card.lastResult.tone]}` : "text-[#4B4A55]"
        }`}
      >
        {card.lastResultText}
      </p>
      <p className="text-xs text-[#4B4A55]">{card.cost.text}</p>
      {card.cost.alert && (
        <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-medium text-[#78350F]">
          {card.cost.alert}
        </p>
      )}
      <ul className="flex flex-wrap gap-x-3 text-xs text-[#4B4A55]">
        {card.details.map((detail) => (
          <li key={detail}>{detail}</li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          aria-label={card.labels.edit}
          onClick={(event) => open({ kind: "editor", editing: find(card.id) }, event.currentTarget)}
          className={`min-h-11 rounded-xl bg-[#4F46E5] px-3 text-sm font-bold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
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
          className={outlined}
        >
          Historique
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label={`Lancer une fois pour essayer « ${card.title} »`}
          onClick={() => {
            const routine = find(card.id);
            if (routine) void run(routine);
          }}
          className={outlined}
        >
          Lancer une fois pour essayer
        </button>
        <button
          type="button"
          disabled={busy}
          aria-label={`Supprimer « ${card.title} »`}
          onClick={(event) => {
            const routine = find(card.id);
            if (routine) open({ kind: "delete", routine }, event.currentTarget);
          }}
          className={`${outlined} text-[#991B1B]`}
        >
          Supprimer
        </button>
      </div>
    </li>
  );

  return (
    <section aria-label="Routines" className="flex flex-col gap-4 text-left">
      <p id={`${uid}-notice`} className="rounded-xl bg-[#EEF2FF] px-3 py-2 text-sm text-[#312E81]">
        {COMPUTER_NOTICE}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {onOpenTasks ? (
          <button type="button" onClick={onOpenTasks} className={outlined}>
            ← Retour aux tâches
          </button>
        ) : (
          <span />
        )}
        <button
          ref={createButton}
          type="button"
          disabled={state.status !== "ready" || defaultOfficeId === ""}
          onClick={(event) => open({ kind: "editor", editing: null }, event.currentTarget)}
          className={`flex min-h-11 items-center gap-2 rounded-2xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-full max-sm:justify-center ${FOCUS_RING}`}
        >
          <PlusIcon className="size-4" />
          Nouvelle routine
        </button>
      </div>

      <p role="status" className={info ? "text-sm font-medium text-[#065F46]" : "sr-only"}>
        {info}
      </p>
      {notice && (
        <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800">
          {notice}
        </p>
      )}

      {state.status === "loading" && (
        <p role="status" className="text-sm text-[#5B5A66]">
          Chargement des routines…
        </p>
      )}
      {state.status === "error" && (
        <div role="alert" className="text-sm">
          <p className="font-medium text-amber-800">
            Les routines n&apos;ont pas pu être chargées. {routineFailureMessage(state.failure)}
          </p>
          <button type="button" onClick={retry} className={`mt-2 ${outlined}`}>
            Réessayer
          </button>
        </div>
      )}
      {state.status === "ready" &&
        (cards.length === 0 ? (
          <p className="text-sm text-[#5B5A66]">{EMPTY_ROUTINES}</p>
        ) : (
          <ul aria-label="Mes routines" className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {cards.map(renderCard)}
          </ul>
        ))}

      {shown?.kind === "editor" && (
        <RoutineEditorDialog
          editing={shown.editing}
          agents={agents}
          workflows={workflows}
          offices={offices}
          timeZone={timeZone}
          defaultOfficeId={defaultOfficeId}
          contextFor={contextFor}
          onSave={save}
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
        <RoutineHistoryDialog routine={shown.routine} history={history} onClose={close} />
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
    </section>
  );
}
