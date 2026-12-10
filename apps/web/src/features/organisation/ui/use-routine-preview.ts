"use client";

import { useMemo } from "react";
import {
  routinePreview,
  type RoutineFormContext,
  type RoutineFormValues,
  type RoutinePreview,
} from "./routine-form-view";

/**
 * L'aperçu des prochaines exécutions, recalculé seulement quand le planning change (pas à chaque
 * lettre du titre : l'estimation de coût parcourt quatre semaines d'échéances).
 */
export function useRoutinePreview(
  values: RoutineFormValues,
  context: RoutineFormContext,
): RoutinePreview {
  const { scheduleKind, date, time, days, dayOfMonth, cron, timeZone, endDate } = values;
  return useMemo(
    () =>
      routinePreview(
        {
          title: "",
          description: "",
          officeId: "",
          assignee: "ceo",
          agentId: "",
          workflowId: "",
          missedPolicy: "run_once",
          scheduleKind,
          date,
          time,
          days,
          dayOfMonth,
          cron,
          timeZone,
          endDate,
        },
        context,
      ),
    [scheduleKind, date, time, days, dayOfMonth, cron, timeZone, endDate, context],
  );
}
