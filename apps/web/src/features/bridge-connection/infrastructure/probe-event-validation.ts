import {
  MAX_TOOL_NAME_LENGTH,
  TOOL_CONTROL_CHARACTERS,
  TOOL_PROBE_OUTCOMES,
  TOOL_PROBE_REQUEST_ID_PATTERN,
  type ToolProbeOutcome,
} from "@open-space/shared/domain";
import type { BridgeEvent } from "@open-space/shared/contracts";

// Revalidation de `tools.probed` (#192). Le bridge ne relaie aucun contenu du serveur sondé, mais
// `serverName` vient de lui (`serverInfo`) : valeurs NON fiables, recopiées champ par champ.

type ToolsProbed = Extract<BridgeEvent, { type: "tools.probed" }>;

const isOutcome = (value: unknown): value is ToolProbeOutcome =>
  typeof value === "string" && (TOOL_PROBE_OUTCOMES as readonly string[]).includes(value);

const transportOf = (value: unknown): "http" | "sse" | undefined =>
  value === "http" || value === "sse" ? value : undefined;

/** Nom annoncé : 1 à `MAX_TOOL_NAME_LENGTH` caractères sans caractère de contrôle, sinon retiré. */
const serverNameOf = (value: unknown): string | undefined =>
  typeof value === "string" &&
  value.length >= 1 &&
  value.length <= MAX_TOOL_NAME_LENGTH &&
  !TOOL_CONTROL_CHARACTERS.test(value)
    ? value
    : undefined;

/**
 * `tools.probed` : `requestId` et `outcome` validés strictement (sinon `null`, le message est
 * ignoré). `open` exige un transport `http` ou `sse` ; son nom annoncé hors bornes est retiré.
 * `oauth` / `key_required` : transport gardé seulement s'il est lisible. Autres issues : l'issue
 * seule. Tout autre champ est perdu.
 */
export function sanitizeToolsProbed(fields: Record<string, unknown>): ToolsProbed | null {
  const { requestId, outcome } = fields;
  if (typeof requestId !== "string" || !TOOL_PROBE_REQUEST_ID_PATTERN.test(requestId)) return null;
  if (!isOutcome(outcome)) return null;
  const transport = transportOf(fields.transport);
  switch (outcome) {
    case "open": {
      if (transport === undefined) return null;
      const serverName = serverNameOf(fields.serverName);
      return {
        type: "tools.probed",
        requestId,
        outcome,
        transport,
        ...(serverName !== undefined && { serverName }),
      };
    }
    case "oauth":
    case "key_required":
      return {
        type: "tools.probed",
        requestId,
        outcome,
        ...(transport !== undefined && { transport }),
      };
    default:
      return { type: "tools.probed", requestId, outcome };
  }
}
