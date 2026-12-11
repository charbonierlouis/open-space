import { BRIDGE_EVENT_TYPES, type BridgeEvent } from "@open-space/shared/contracts";
import { CEO_REQUEST_ID_PATTERN } from "@open-space/shared/domain";

import { isValidSecretsStored, sanitizeToolsDiscovered } from "./discovery-event-validation";
import { sanitizeToolsProbed } from "./probe-event-validation";

const EVENT_TYPES: ReadonlySet<string> = new Set(BRIDGE_EVENT_TYPES);
/** Événements de la discussion avec le CEO (#126) : rattachés à une demande par `requestId`. */
const CEO_CHAT_EVENTS: ReadonlySet<string> = new Set([
  "ceo.delta",
  "ceo.proposal",
  "ceo.done",
  "ceo.chat_failed",
]);

/** Parse un message brut ; renvoie `null` si JSON invalide ou type inconnu. */
export function parseBridgeEvent(data: unknown): BridgeEvent | null {
  if (typeof data !== "string") return null;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const type = (value as { type?: unknown }).type;
  if (typeof type !== "string" || !EVENT_TYPES.has(type)) return null;
  // Événements dont le contenu est revalidé ici (#148) : références proposées à l'import.
  const fields = value as Record<string, unknown>;
  if (type === "tools.discovered") return sanitizeToolsDiscovered(fields) as BridgeEvent | null;
  if (type === "tools.secrets_stored" && !isValidSecretsStored(fields)) return null;
  // Sonde d'adresse MCP (#192) : réponse recopiée champ par champ (nom annoncé par le serveur).
  if (type === "tools.probed") return sanitizeToolsProbed(fields);
  // Discussion avec le CEO (#126) : sans `requestId` lisible, l'événement ne peut être rattaché à rien ;
  // le contenu est revalidé par la couche anti-corruption de l'Organisation (jamais supposé conforme).
  if (
    CEO_CHAT_EVENTS.has(type) &&
    !(typeof fields.requestId === "string" && CEO_REQUEST_ID_PATTERN.test(fields.requestId))
  ) {
    return null;
  }
  return value as BridgeEvent;
}
