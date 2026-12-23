"use client";

import { useCallback, useEffect, useState } from "react";
import type { PendingQuestionItem } from "../application/list-pending-questions";
import { useOrganisation } from "./organisation-provider";

export type PendingQuestionsState =
  | { readonly status: "loading" }
  | { readonly status: "unavailable" }
  | { readonly status: "ready"; readonly questions: readonly PendingQuestionItem[] };

/**
 * Questions en attente de l'équipe (#262), lues au serveur et relues quand les tâches changent (elles
 * sont rechargées à chaque événement de l'ordinateur). Une relecture qui échoue garde la liste connue.
 */
export function usePendingQuestions(): {
  state: PendingQuestionsState;
  retry: () => void;
} {
  const { tasks, status, listPendingQuestions } = useOrganisation();
  const [state, setState] = useState<PendingQuestionsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status === "loading") return;
    let current = true;
    void listPendingQuestions().then((result) => {
      if (!current) return;
      setState((known) => {
        if (result.ok) return { status: "ready", questions: result.value };
        return known.status === "ready" ? known : { status: "unavailable" };
      });
    });
    return () => {
      current = false;
    };
  }, [tasks, status, listPendingQuestions, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((count) => count + 1);
  }, []);
  return { state, retry };
}
