"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImportInstalledTools, type ToolImportTarget } from "../application/import-installed-tools";
import {
  INITIAL_IMPORT_FLOW,
  awaitsSecrets,
  applyImportFlow,
  startImportFlow,
  type ImportFlowEvent,
  type ImportFlowState,
} from "../application/tool-import-flow";
import type { ToolRef } from "../domain/tool";
import { CryptoIdGenerator } from "../infrastructure/system/crypto-id-generator";
import type { ClaudeImportAccess } from "./claude-import-access";

/** Au-delà, le bridge est réputé muet : la boîte propose de réessayer. */
export const DISCOVERY_TIMEOUT_MS = 20_000;
/** Au-delà, la réponse du coffre local est réputée perdue. */
export const SECRETS_TIMEOUT_MS = 20_000;

export interface ClaudeImport {
  readonly state: ImportFlowState;
  /** Ouvre la boîte et demande la liste. */
  open: () => void;
  close: () => void;
  toggle: (entryId: string) => void;
  keepSecrets: (entryId: string) => void;
  /** Ajoute les entrées cochées, puis demande le rangement des secrets choisis. */
  run: () => Promise<void>;
}

/**
 * État de la boîte d'import : le flux (`applyImportFlow`) piloté par les réponses du bridge et par le
 * cas d'usage `ImportInstalledTools`. Aucune règle ici : ce hook ne fait que relier.
 */
export function useClaudeImport(
  access: ClaudeImportAccess,
  existing: readonly ToolRef[],
  target: ToolImportTarget,
): ClaudeImport {
  const [state, setState] = useState<ImportFlowState>(INITIAL_IMPORT_FLOW);
  const stateRef = useRef(state);
  const existingRef = useRef(existing);
  const targetRef = useRef(target);
  useEffect(() => {
    stateRef.current = state;
    existingRef.current = existing;
    targetRef.current = target;
  });

  const dispatch = useCallback((event: ImportFlowEvent) => {
    setState((current) => applyImportFlow(current, event));
  }, []);

  useEffect(
    () =>
      access.bridge.subscribe((notice) => {
        if (notice.type === "discovered") dispatch({ type: "discovered", report: notice.report });
        else if (notice.type === "secrets_error") {
          dispatch({ type: "secrets_error", requestId: notice.requestId });
        } else if (notice.type === "secrets_stored") {
          dispatch({
            type: "secrets_stored",
            reply: { requestId: notice.requestId, results: notice.results },
          });
        } else dispatch({ type: "unlinked" });
      }),
    [access.bridge, dispatch],
  );

  // Le bridge ne répond pas : on ne reste pas à attendre.
  useEffect(() => {
    if (state.phase !== "loading") return;
    const timer = setTimeout(() => dispatch({ type: "unavailable" }), DISCOVERY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [state.phase, dispatch]);

  // Le coffre ne répond pas : « Rangement en cours… » ne reste pas affiché indéfiniment.
  const waitingSecrets = awaitsSecrets(state);
  useEffect(() => {
    if (!waitingSecrets) return;
    const timer = setTimeout(() => dispatch({ type: "secrets_timeout" }), SECRETS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waitingSecrets, dispatch]);

  // L'import n'est plus possible (version, lien) boîte ouverte : la liste n'est plus fiable.
  useEffect(() => {
    if (access.available) return;
    const timer = setTimeout(() => dispatch({ type: "unlinked" }), 0);
    return () => clearTimeout(timer);
  }, [access.available, dispatch]);

  const open = useCallback(() => {
    setState(startImportFlow());
    if (!access.bridge.discover()) dispatch({ type: "unavailable" });
  }, [access.bridge, dispatch]);

  const close = useCallback(() => setState(INITIAL_IMPORT_FLOW), []);

  const run = useCallback(async () => {
    const current = stateRef.current;
    if (current.phase !== "ready") return;
    dispatch({ type: "importing" });
    const useCase = new ImportInstalledTools({
      target: { add: (draft, tool) => targetRef.current.add(draft, tool) },
      secrets: access.bridge,
      ids: new CryptoIdGenerator(),
    });
    const outcome = await useCase.execute({
      report: current.report,
      existing: existingRef.current,
      selection: current.selection,
    });
    dispatch({ type: "imported", outcome });
  }, [access.bridge, dispatch]);

  return {
    state,
    open,
    close,
    toggle: (entryId) => dispatch({ type: "toggle", entryId }),
    keepSecrets: (entryId) => dispatch({ type: "keep_secrets", entryId }),
    run,
  };
}
