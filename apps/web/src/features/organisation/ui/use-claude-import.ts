"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImportClaudeDesktopConnectors } from "../application/import-claude-desktop-connectors";
import { ImportInstalledTools, type ToolImportTarget } from "../application/import-installed-tools";
import {
  INITIAL_IMPORT_FLOW,
  applyImportFlow,
  startImportFlow,
  type ImportFlowEvent,
  type ImportFlowState,
} from "../application/tool-import-flow";
import { EMPTY_IMPORT_SELECTION } from "../application/tool-import-list";
import type { ToolRef } from "../domain/tool";
import type { ClaudeDesktopImportAccess, ClaudeImportAccess } from "./claude-import-access";

/** Au-delà, le bridge est réputé muet : la boîte propose de réessayer (Claude Desktop : message dans son groupe). */
export const DISCOVERY_TIMEOUT_MS = 20_000;

export interface ClaudeImport {
  readonly state: ImportFlowState;
  /** Ouvre la boîte et demande la liste. */
  open: () => void;
  close: () => void;
  toggle: (entryId: string) => void;
  /** Coche ou décoche un connecteur de Claude Desktop. */
  toggleClaudeDesktop: (entryId: string) => void;
  /** Ajoute les entrées cochées : les plugins, puis les connecteurs un par un. */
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
  claudeDesktopAccess?: ClaudeDesktopImportAccess,
): ClaudeImport {
  const claudeDesktopOn = claudeDesktopAccess?.available === true;
  const claudeDesktopBridge = claudeDesktopAccess?.bridge;
  const [state, setState] = useState<ImportFlowState>(INITIAL_IMPORT_FLOW);
  const stateRef = useRef(state);
  // Fenêtre démontée : l'import des connecteurs s'arrête avant l'entrée suivante.
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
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
        else dispatch({ type: "unlinked" });
      }),
    [access.bridge, dispatch],
  );

  // Claude Desktop (#359, v29) : sa découverte et la liste des connecteurs de Claude Code.
  useEffect(() => {
    if (!claudeDesktopOn || !claudeDesktopBridge) return;
    return claudeDesktopBridge.subscribe((notice) => {
      if (notice.type === "claude_desktop_discovered") {
        dispatch({ type: "claude_desktop_discovered", discovery: notice.discovery });
      } else if (notice.type === "listed" && notice.list.state === "ok") {
        dispatch({ type: "connectors_listed", names: notice.list.connectors.map((c) => c.name) });
      }
    });
  }, [claudeDesktopOn, claudeDesktopBridge, dispatch]);

  // Claude Desktop ne répond pas : un message dans son groupe, sans bloquer les plugins.
  const desktopPending =
    (state.phase === "loading" || state.phase === "ready") && state.desktop?.state === "pending";
  useEffect(() => {
    if (!desktopPending) return;
    const timer = setTimeout(
      () => dispatch({ type: "claude_desktop_timeout" }),
      DISCOVERY_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [desktopPending, dispatch]);

  // Le bridge ne répond pas : on ne reste pas à attendre.
  useEffect(() => {
    if (state.phase !== "loading") return;
    const timer = setTimeout(() => dispatch({ type: "unavailable" }), DISCOVERY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [state.phase, dispatch]);

  // L'import n'est plus possible (version, lien) boîte ouverte : la liste n'est plus fiable.
  useEffect(() => {
    if (access.available) return;
    const timer = setTimeout(() => dispatch({ type: "unlinked" }), 0);
    return () => clearTimeout(timer);
  }, [access.available, dispatch]);

  const open = useCallback(() => {
    setState(startImportFlow({ desktop: claudeDesktopOn }));
    if (!access.bridge.discover()) dispatch({ type: "unavailable" });
    if (claudeDesktopOn && claudeDesktopBridge) {
      if (!claudeDesktopBridge.discoverClaudeDesktop())
        dispatch({ type: "claude_desktop_timeout" });
      claudeDesktopBridge.list();
    }
  }, [access.bridge, claudeDesktopOn, claudeDesktopBridge, dispatch]);

  const close = useCallback(() => setState(INITIAL_IMPORT_FLOW), []);

  const run = useCallback(async () => {
    const current = stateRef.current;
    if (current.phase !== "ready") return;
    dispatch({ type: "importing" });
    const useCase = new ImportInstalledTools({
      target: { add: (draft, tool) => targetRef.current.add(draft, tool) },
    });
    const outcome = await useCase.execute({
      report: current.report,
      existing: existingRef.current,
      selection: current.selection,
    });
    const desktop = current.desktop;
    if (!claudeDesktopBridge || desktop?.state !== "ok") {
      dispatch({ type: "imported", outcome });
      return;
    }
    abort.current = new AbortController();
    const rows = await new ImportClaudeDesktopConnectors({ bridge: claudeDesktopBridge }).execute({
      entries: desktop.entries,
      connectorNames: current.connectorNames ?? [],
      selection: current.claudeDesktopSelection ?? EMPTY_IMPORT_SELECTION,
      signal: abort.current.signal,
      onWaiting: (name) => dispatch({ type: "claude_desktop_waiting", name }),
    });
    dispatch({ type: "imported", outcome, desktop: rows });
  }, [dispatch, claudeDesktopBridge]);

  return {
    state,
    open,
    close,
    toggle: (entryId) => dispatch({ type: "toggle", entryId }),
    toggleClaudeDesktop: (entryId) => dispatch({ type: "claude_desktop_toggle", entryId }),
    run,
  };
}
