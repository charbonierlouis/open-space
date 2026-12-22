"use client";

import { CARD } from "@/shared/ui/surface";
import { useEffect, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineRun } from "../application/routine-api";
import type { Result } from "../domain/result";
import { HISTORY_EMPTY, HISTORY_LIMIT, historyRows, type HistoryRow } from "./routine-history-view";
import type { ResultTone } from "./routine-list-view";
import { routineFailureMessage } from "./routine-save";

/** Le résultat se lit par son icône et son texte, pas par la seule couleur. */
const TONES: Record<ResultTone, { icon: string; color: string }> = {
  good: { icon: "✓", color: "text-success" },
  waiting: { icon: "…", color: "text-warning" },
  warning: { icon: "!", color: "text-warning" },
  bad: { icon: "✕", color: "text-danger" },
};

/** Historique d'une routine : chaque exécution est une tâche liée, chaque échéance ignorée est tracée. */
export function RoutineHistoryDialog({
  routine,
  history,
  onClose,
}: {
  routine: { id: Id; title: string; timeZone: string };
  history: (id: Id, limit: number) => Promise<Result<RoutineRun[], CompanyApiFailure>>;
  onClose: () => void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ready"; rows: HistoryRow[] }
  >({ status: "loading" });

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
  }, [history, routine.id, routine.timeZone]);

  return (
    <SubDialog title={`Historique · ${routine.title}`} onClose={onClose} width="36rem">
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
              </li>
            ))}
          </ul>
        ))}
    </SubDialog>
  );
}
