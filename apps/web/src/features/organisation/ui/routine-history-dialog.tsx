"use client";

import { BUTTON } from "@/shared/ui/button";
import { CARD } from "@/shared/ui/surface";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineRun } from "../application/routine-api";
import type { WorkflowRunView } from "../application/workflow-run-api";
import type { Result } from "../domain/result";
import { KEEP_LABEL, STOP_LABEL, stopConfirmation } from "./routine-blocked-view";
import {
  BACK_TO_HISTORY,
  DETAIL_FAILED,
  DETAIL_LABEL,
  HISTORY_EMPTY,
  HISTORY_LIMIT,
  TASK_LABEL,
  historyRows,
  type HistoryRow,
} from "./routine-history-view";
import type { ResultTone } from "./routine-list-view";
import { routineFailureMessage } from "./routine-save";
import { TaskConfirmDialog } from "./task-confirm-dialog";
import type { KnownGroups } from "./workflow-agents";
import { WorkflowRunDialog } from "./workflow-run-dialog";

/** Le résultat se lit par son icône et son texte, pas par la seule couleur. */
const TONES: Record<ResultTone, { icon: string; color: string }> = {
  good: { icon: "✓", color: "text-success" },
  waiting: { icon: "…", color: "text-warning" },
  warning: { icon: "!", color: "text-warning" },
  bad: { icon: "✕", color: "text-danger" },
};

type RunState =
  | { readonly status: "loading" | "error" }
  | { readonly status: "ready"; readonly run: WorkflowRunView };

/**
 * Historique d'une routine : chaque exécution est une tâche liée, chaque échéance ignorée est tracée.
 * Une exécution de workflow s'ouvre sur son détail étape par étape (#234), la même vue que depuis la
 * tâche ; au retour, le focus revient sur la ligne d'origine.
 */
export function RoutineHistoryDialog({
  routine,
  upcoming,
  agents,
  groups = null,
  history,
  runOf,
  onAct,
  onOpenTask,
  onClose,
}: {
  routine: { id: Id; title: string; timeZone: string };
  /** Prochaine échéance en toutes lettres (confirmation d'arrêt) ; `null` s'il n'y en a pas. */
  upcoming: string | null;
  agents: readonly { readonly id: Id; readonly name: string }[];
  /** Les groupes, qui nomment les étapes confiées à un groupe (#418). */
  groups?: KnownGroups;
  history: (id: Id, limit: number) => Promise<Result<RoutineRun[], CompanyApiFailure>>;
  runOf: (taskId: Id) => Promise<Result<WorkflowRunView | null, CompanyApiFailure>>;
  /** « Relancer l'étape » ou « Arrêter le workflow » depuis le détail. */
  onAct: (taskId: Id, action: "retry" | "stop") => Promise<Result<void, string>>;
  onOpenTask?: ((taskId: Id) => void) | undefined;
  onClose: () => void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; rows: HistoryRow[] }
  >({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [detail, setDetail] = useState<{ row: HistoryRow; taskId: Id } | null>(null);
  const [runState, setRunState] = useState<RunState>({ status: "loading" });
  const [confirmingStop, setConfirmingStop] = useState(false);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  /** La ligne dont on revient : elle reprend le focus. */
  const [lastRow, setLastRow] = useState<string | null>(null);
  // Rang des lectures du détail : une réponse tardive ne remplace pas celle d'une autre ligne.
  const reading = useRef(0);

  useEffect(() => {
    let active = true;
    void history(routine.id, HISTORY_LIMIT).then((result) => {
      if (!active) return;
      setState(
        result.ok
          ? { status: "ready", rows: historyRows(result.value, routine.timeZone, Date.now()) }
          : { status: "error", message: routineFailureMessage(result.error) },
      );
    });
    return () => {
      active = false;
    };
  }, [history, routine.id, routine.timeZone, attempt]);

  const readRun = useCallback(
    async (taskId: Id) => {
      const rank = ++reading.current;
      const result = await runOf(taskId);
      if (rank !== reading.current) return;
      setRunState(
        result.ok && result.value ? { status: "ready", run: result.value } : { status: "error" },
      );
    },
    [runOf],
  );

  const openDetail = (row: HistoryRow, taskId: Id) => {
    setDetail({ row, taskId });
    setLastRow(row.key);
    setActionError(null);
    setRunState({ status: "loading" });
    void readRun(taskId);
  };
  const back = () => {
    reading.current += 1;
    setDetail(null);
    setConfirmingStop(false);
  };

  const act = async (action: "retry" | "stop") => {
    if (!detail) return;
    setPending(true);
    setActionError(null);
    const done = await onAct(detail.taskId, action);
    if (done.ok) {
      await readRun(detail.taskId);
      setConfirmingStop(false);
      setAttempt((count) => count + 1);
    } else {
      setActionError(done.error);
    }
    setPending(false);
  };

  if (detail && confirmingStop) {
    return (
      <TaskConfirmDialog
        {...stopConfirmation(routine.title, upcoming)}
        keepLabel={KEEP_LABEL}
        confirmLabel={STOP_LABEL}
        pending={pending}
        error={actionError}
        onConfirm={() => void act("stop")}
        onClose={() => {
          setActionError(null);
          setConfirmingStop(false);
        }}
      />
    );
  }

  if (detail && runState.status === "ready") {
    return (
      <WorkflowRunDialog
        title={routine.title}
        heading={`Exécution : ${detail.row.when}`}
        run={runState.run}
        agents={agents}
        groups={groups}
        pending={pending}
        error={actionError}
        onRetry={() => act("retry")}
        onStop={() => {
          setActionError(null);
          setConfirmingStop(true);
        }}
        back={{ label: BACK_TO_HISTORY, onBack: back }}
        onClose={back}
      />
    );
  }

  if (detail) {
    return (
      <SubDialog title={`Exécution : ${detail.row.when}`} onClose={back} width="38rem">
        <div className="flex flex-col items-start gap-3 text-sm">
          {runState.status === "loading" ? (
            <p role="status" className="text-muted">
              Chargement du détail…
            </p>
          ) : (
            <>
              <p role="alert" className="font-medium text-danger">
                {DETAIL_FAILED}
              </p>
              <button
                type="button"
                onClick={() => {
                  setRunState({ status: "loading" });
                  void readRun(detail.taskId);
                }}
                className={BUTTON.secondary}
              >
                Réessayer
              </button>
            </>
          )}
          <button type="button" onClick={back} className={BUTTON.discrete}>
            {BACK_TO_HISTORY}
          </button>
        </div>
      </SubDialog>
    );
  }

  return (
    <SubDialog
      title={`Historique · ${routine.title}`}
      onClose={onClose}
      width="36rem"
      {...(lastRow ? { initialFocus: `[data-history-row="${lastRow}"]` } : {})}
    >
      {state.status === "loading" && (
        <p role="status" className="text-sm text-muted">
          Chargement de l&apos;historique…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-sm font-medium text-danger">
          {state.message}
        </p>
      )}
      {state.status === "ready" &&
        (state.rows.length === 0 ? (
          <p className="text-sm text-muted">{HISTORY_EMPTY}</p>
        ) : (
          <ul
            className="flex flex-col gap-2"
            aria-label="Exécutions, de la plus récente à la plus ancienne"
          >
            {state.rows.map((row) => (
              <li key={row.key} className={`${CARD} flex flex-col gap-1 text-sm`}>
                <span className="font-semibold">{row.when}</span>
                {row.title && <span className="break-words text-muted">{row.title}</span>}
                <span className={`text-xs font-bold ${TONES[row.tone].color}`}>
                  <span aria-hidden="true">{TONES[row.tone].icon} </span>
                  {row.outcome}
                </span>
                <HistoryRowActions row={row} onOpenDetail={openDetail} onOpenTask={onOpenTask} />
              </li>
            ))}
          </ul>
        ))}
    </SubDialog>
  );
}

function HistoryRowActions({
  row,
  onOpenDetail,
  onOpenTask,
}: {
  row: HistoryRow;
  onOpenDetail: (row: HistoryRow, taskId: Id) => void;
  onOpenTask?: ((taskId: Id) => void) | undefined;
}) {
  const { taskId, detailLabel, taskLabel } = row;
  if (taskId === null || (!detailLabel && !onOpenTask)) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {detailLabel && (
        <button
          type="button"
          data-history-row={row.key}
          aria-label={detailLabel}
          onClick={() => onOpenDetail(row, taskId)}
          className={BUTTON.discrete}
        >
          {DETAIL_LABEL}
        </button>
      )}
      {onOpenTask && taskLabel && (
        <button
          type="button"
          aria-label={taskLabel}
          onClick={() => onOpenTask(taskId)}
          className={BUTTON.discrete}
        >
          {TASK_LABEL}
        </button>
      )}
    </div>
  );
}
