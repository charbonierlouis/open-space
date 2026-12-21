"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImportDesktopConnectors } from "../application/import-desktop-connectors";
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
  toggleDesktop: (entryId: string) => void;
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
  desktopAccess?: ClaudeDesktopImportAccess,
): ClaudeImport {
  const desktopOn = desktopAccess?.available === true;
  const desktopBridge = desktopAccess?.bridge;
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
        else dispatch({ type: "unlinked" });
      }),
    [access.bridge, dispatch],
  );

  // Claude Desktop (#359, v29) : sa découverte et la liste des connecteurs de Claude Code.
  useEffect(() => {
    if (!desktopOn || !desktopBridge) return;
    return desktopBridge.subscribe((notice) => {
      if (notice.type === "desktop_discovered") {
        dispatch({ type: "desktop_discovered", discovery: notice.discovery });
      } else if (notice.type === "listed" && notice.list.state === "ok") {
        dispatch({ type: "connectors_listed", names: notice.list.connectors.map((c) => c.name) });
      }
    });
  }, [desktopOn, desktopBridge, dispatch]);

  // Claude Desktop ne répond pas : un message dans son groupe, sans bloquer les plugins.
  const desktopPending =
    (state.phase === "loading" || state.phase === "ready") && state.desktop?.state === "pending";
  useEffect(() => {
    if (!desktopPending) return;
    const timer = setTimeout(() => dispatch({ type: "desktop_timeout" }), DISCOVERY_TIMEOUT_MS);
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
    setState(startImportFlow({ desktop: desktopOn }));
    if (!access.bridge.discover()) dispatch({ type: "unavailable" });
    if (desktopOn && desktopBridge) {
      if (!desktopBridge.discoverDesktop()) dispatch({ type: "desktop_timeout" });
      desktopBridge.list();
    }
  }, [access.bridge, desktopOn, desktopBridge, dispatch]);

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
    if (!desktopBridge || desktop?.state !== "ok") {
      dispatch({ type: "imported", outcome });
      return;
    }
    const rows = await new ImportDesktopConnectors({ bridge: desktopBridge }).execute({
      entries: desktop.entries,
      connectorNames: current.connectorNames ?? [],
      selection: current.desktopSelection ?? EMPTY_IMPORT_SELECTION,
      onWaiting: (name) => dispatch({ type: "desktop_waiting", name }),
    });
    dispatch({ type: "imported", outcome, desktop: rows });
  }, [dispatch, desktopBridge]);

  return {
    state,
    open,
    close,
    toggle: (entryId) => dispatch({ type: "toggle", entryId }),
    toggleDesktop: (entryId) => dispatch({ type: "desktop_toggle", entryId }),
    run,
  };
}
