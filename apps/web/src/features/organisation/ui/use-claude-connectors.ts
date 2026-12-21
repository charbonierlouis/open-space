"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ClaudeConnectorDraft } from "@open-space/shared/domain";
import {
  INITIAL_CONNECTORS_STATE,
  applyConnectorsEvent,
  type ConnectorsState,
} from "../application/claude-connectors-state";
import type { ClaudeConnectorsAccess } from "./claude-connectors-access";

export interface ClaudeConnectors {
  readonly state: ConnectorsState;
  /** Relit la liste dans Claude Code (« Actualiser »). */
  refresh: () => void;
  /** Ajoute un connecteur (accord sur l'ordinateur) ; `true` s'il est ajouté. */
  add: (draft: ClaudeConnectorDraft) => Promise<boolean>;
  /** Retire un connecteur personnel (accord sur l'ordinateur) ; `true` s'il est retiré. */
  remove: (name: string) => Promise<boolean>;
  /** Autorise (ou cesse d'autoriser) un connecteur automatiquement ; l'activation demande l'accord sur l'ordinateur. */
  setAutoAllowed: (name: string, trusted: boolean) => Promise<boolean>;
  /** Ouvre la connexion dans un terminal de l'ordinateur. */
  login: (name: string) => void;
  dismissNotice: () => void;
}

/**
 * État de la section des connecteurs : l'état pur (`applyConnectorsEvent`) piloté par les réponses du
 * bridge. Aucune règle ici : ce hook ne fait que relier. La liste est demandée à l'ouverture et à chaque
 * retour de l'ordinateur ; le bridge la rediffuse après chaque changement.
 */
export function useClaudeConnectors(access: ClaudeConnectorsAccess): ClaudeConnectors {
  const [state, dispatch] = useReducer(applyConnectorsEvent, INITIAL_CONNECTORS_STATE);
  const { available, bridge } = access;
  // Évite de lancer une opération après le démontage (la réponse arrive plus tard).
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!available) return;
    const stop = bridge.subscribe((notice) => {
      switch (notice.type) {
        case "listed":
          return dispatch({ type: "listed", list: notice.list });
        case "login_started":
          return dispatch({ type: "login_started", name: notice.name });
        case "login_failed":
          return dispatch({ type: "login_failed", name: notice.name, reason: notice.reason });
        case "unlinked":
          return dispatch({ type: "unlinked" });
      }
    });
    dispatch({ type: "list_requested" });
    if (!bridge.list()) dispatch({ type: "unlinked" });
    return stop;
  }, [available, bridge]);

  const refresh = useCallback(() => {
    dispatch({ type: "list_requested" });
    if (!bridge.list(true)) dispatch({ type: "unlinked" });
  }, [bridge]);

  const add = useCallback(
    async (draft: ClaudeConnectorDraft) => {
      dispatch({ type: "add_started" });
      const outcome = await bridge.add(draft);
      if (mounted.current) dispatch({ type: "add_done", outcome });
      return outcome.ok;
    },
    [bridge],
  );

  const remove = useCallback(
    async (name: string) => {
      dispatch({ type: "remove_started", name });
      const outcome = await bridge.remove(name);
      if (mounted.current) dispatch({ type: "remove_done", name, outcome });
      return outcome.ok;
    },
    [bridge],
  );

  const setAutoAllowed = useCallback(
    async (name: string, trusted: boolean) => {
      dispatch({ type: "trust_started", name, trusted });
      const outcome = await bridge.trust(name, trusted);
      if (mounted.current) dispatch({ type: "trust_done", name, trusted, outcome });
      return outcome.ok;
    },
    [bridge],
  );

  const login = useCallback(
    (name: string) => {
      dispatch({ type: "login_requested", name });
      if (!bridge.login(name)) dispatch({ type: "login_not_sent", name });
    },
    [bridge],
  );

  const dismissNotice = useCallback(() => dispatch({ type: "notice_dismissed" }), []);

  return { state, refresh, add, remove, setAutoAllowed, login, dismissNotice };
}
