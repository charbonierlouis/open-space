import type { BridgeEvent } from "@open-space/shared/contracts";
import type { ProbeResult } from "../../domain/tools/probe/probe-outcome";

type ToolsProbed = Extract<BridgeEvent, { type: "tools.probed" }>;

// Traduction de la sonde d'adresse MCP (#192) vers le protocole. Chaque champ est recopié un à un,
// selon l'issue : un champ superflu du domaine (corps, en-tête, nom hors `open`) n'atteint jamais le
// message.

/** Réponse `tools.probed` à l'émetteur de la commande `requestId`. */
export function toToolsProbed(requestId: string, result: ProbeResult): ToolsProbed {
  const base = { type: "tools.probed" as const, requestId };
  switch (result.outcome) {
    case "open":
      return {
        ...base,
        outcome: "open",
        transport: result.transport,
        ...(result.serverName === undefined ? {} : { serverName: result.serverName }),
      };
    case "oauth":
    case "key_required":
      return {
        ...base,
        outcome: result.outcome,
        ...(result.transport === undefined ? {} : { transport: result.transport }),
      };
    case "not_mcp":
    case "unreachable":
    case "invalid":
    case "forbidden_address":
    case "rate_limited":
      return { ...base, outcome: result.outcome };
  }
}
