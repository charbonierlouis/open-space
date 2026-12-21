"use client";

import { useEffect, useState } from "react";
import type { ClaudeConnector } from "@open-space/shared/domain";
import type { ClaudeConnectorsBridge } from "@/features/organisation/application/claude-connectors-bridge";

/**
 * Dernière liste des connecteurs de Claude Code rapportée par le bridge (#298), hors de la section
 * « Connecteurs » : la demande de permission et le fil de la tâche en ont besoin. Demandée dès que
 * l'ordinateur est relié (`active`), rafraîchie à chaque `connectors.listed` ; `null` tant qu'elle est
 * inconnue (ou si Claude Code n'est pas disponible).
 */
export function useClaudeConnectorList(
  bridge: ClaudeConnectorsBridge,
  active: boolean,
): readonly ClaudeConnector[] | null {
  const [connectors, setConnectors] = useState<readonly ClaudeConnector[] | null>(null);
  useEffect(() => {
    if (!active) return;
    const stop = bridge.subscribe((notice) => {
      if (notice.type === "listed") {
        setConnectors(notice.list.state === "ok" ? notice.list.connectors : null);
      } else if (notice.type === "unlinked") {
        setConnectors(null);
      }
    });
    bridge.list();
    return stop;
  }, [bridge, active]);
  return active ? connectors : null;
}
