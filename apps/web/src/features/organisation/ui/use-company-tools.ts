"use client";

import { useCallback, useEffect, useState } from "react";
import type { ToolsApi } from "../application/tools-api";
import type { ToolRef } from "../domain/tool";
import { composeTools } from "./compose-tools";

export type CompanyToolsState =
  | { readonly status: "loading" }
  | { readonly status: "unavailable" }
  | { readonly status: "ready"; readonly tools: readonly ToolRef[] };

/** Outils de l'entreprise, chargés au montage ; `api` sert aux écritures (accès, ajout, retrait). */
export function useCompanyTools(): {
  state: CompanyToolsState;
  api: ToolsApi;
  setTools: (update: (current: readonly ToolRef[]) => readonly ToolRef[]) => void;
  retry: () => void;
} {
  const [api] = useState(composeTools);
  const [state, setState] = useState<CompanyToolsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void api.list().then((result) => {
      if (!current) return;
      setState(result.ok ? { status: "ready", tools: result.value } : { status: "unavailable" });
    });
    return () => {
      current = false;
    };
  }, [api, attempt]);

  const setTools = useCallback(
    (update: (current: readonly ToolRef[]) => readonly ToolRef[]) =>
      setState((previous) =>
        previous.status === "ready" ? { status: "ready", tools: update(previous.tools) } : previous,
      ),
    [],
  );
  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((value) => value + 1);
  }, []);
  return { state, api, setTools, retry };
}
