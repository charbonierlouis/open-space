"use client";

import { useEffect, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { CompanyApiFailure } from "../application/company-api";
import type { RoutineRun } from "../application/routine-api";
import type { Result } from "../domain/result";
import { HISTORY_EMPTY, HISTORY_LIMIT, historyRows, type HistoryRow } from "./routine-history-view";
import type { ResultTone } from "./routine-list-view";
import { routineFailureMessage } from "./routine-save";

const TONES: Record<ResultTone, string> = {
  good: "bg-[#ECFDF5] text-[#065F46]",
  waiting: "bg-[#FEF3C7] text-[#78350F]",
  warning: "bg-[#FEF3C7] text-[#78350F]",
  bad: "bg-[#FEF2F2] text-[#991B1B]",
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
        <p role="status" className="text-sm text-[#4B4A55]">
          Chargement de l&apos;historique…
        </p>
      )}
      {state.status === "error" && (
        <p role="alert" className="text-sm font-medium text-red-800">
          {state.message}
        </p>
      )}
      {state.status === "ready" &&
        (state.rows.length === 0 ? (
          <p className="text-sm text-[#4B4A55]">{HISTORY_EMPTY}</p>
        ) : (
          <ul
            className="flex flex-col gap-2"
            aria-label="Exécutions, de la plus récente à la plus ancienne"
          >
            {state.rows.map((row) => (
              <li
                key={row.key}
                className="flex flex-col gap-1 rounded-xl border border-[#E6E3DC] bg-white px-3 py-2 text-sm"
              >
                <span className="font-semibold">{row.when}</span>
                {row.title && <span className="break-words text-[#4B4A55]">{row.title}</span>}
                <span
                  className={`self-start rounded-lg px-2 py-0.5 text-xs font-bold ${TONES[row.tone]}`}
                >
                  {row.outcome}
                </span>
              </li>
            ))}
          </ul>
        ))}
    </SubDialog>
  );
}
