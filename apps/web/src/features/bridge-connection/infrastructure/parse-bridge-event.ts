import { BRIDGE_EVENT_TYPES, type BridgeEvent } from "@open-space/shared/contracts";

const EVENT_TYPES: ReadonlySet<string> = new Set(BRIDGE_EVENT_TYPES);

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
  return value as BridgeEvent;
}
