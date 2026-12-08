import {
  MIN_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  type AppCommand,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import type { LaunchMode } from "@open-space/shared/domain";
import type { BridgeCommand } from "../domain/commands";
import { isTokenTooLong } from "../domain/pairing";
import type { ConnectionSignal } from "../domain/signals";

/** Plage de protocole annoncée par le site (#155) : un bridge v12, strict, accepte le minimum. */
const APP_PROTOCOL = {
  protocolVersion: MIN_PROTOCOL_VERSION,
  maxProtocolVersion: PROTOCOL_VERSION,
} as const;

/** Valeur non fiable : seul un mode connu est retenu (`null` pour un bridge ≤ v12). */
function toLaunchMode(value: unknown): LaunchMode | null {
  return value === "desktop" || value === "cli" ? value : null;
}

function boundedInt(value: unknown, min: number, max: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

/** `BridgeCommand` (domaine) → `AppCommand` (DTO du protocole). */
export function toAppCommand(command: BridgeCommand): AppCommand {
  switch (command.type) {
    case "Authenticate":
      return { type: "app.hello", ...APP_PROTOCOL, token: command.token };
    case "Pair":
      return { type: "app.pair", ...APP_PROTOCOL, code: command.code };
    case "Forward":
      // Le message vient de la couche anti-corruption d'un autre contexte, qui a construit un DTO
      // du protocole ; `post` a déjà refusé `app.hello`.
      return command.message as unknown as AppCommand;
  }
}

/** `BridgeEvent` (DTO) → signal de connexion ; `null` pour les événements d'autres contextes. */
export function toConnectionSignal(event: BridgeEvent): ConnectionSignal | null {
  switch (event.type) {
    case "bridge.hello":
      return {
        type: "hello",
        protocolVersion: event.protocolVersion,
        bridgeVersion: event.bridgeVersion,
        launchMode: toLaunchMode(event.launchMode),
      };
    case "bridge.rejected":
      return {
        type: "rejected",
        reason: event.reason,
        protocolVersion: event.protocolVersion,
        ...(event.reason === "protocol_mismatch"
          ? {
              minProtocolVersion: event.minProtocolVersion ?? null,
              outdated: event.outdated ?? null,
              launchMode: toLaunchMode(event.launchMode),
              maintenance: event.maintenance === true,
            }
          : {}),
      };
    case "bridge.update_status":
      return {
        type: "update_status",
        requestId: event.requestId,
        state: event.state,
        // Valeurs non fiables : hors bornes, elles sont ignorées.
        runningAgents: boundedInt(event.runningAgents, 0, Number.MAX_SAFE_INTEGER),
        percent: boundedInt(event.percent, 0, 100),
        version:
          typeof event.version === "string" && event.version.length <= 32
            ? event.version
            : undefined,
      };
    case "bridge.paired":
      // Valeur non fiable : un token vide, non textuel ou trop long est ignoré (pas de signal).
      return typeof event.token === "string" && event.token !== "" && !isTokenTooLong(event.token)
        ? { type: "paired", token: event.token }
        : null;
    case "bridge.heartbeat":
      return { type: "heartbeat" };
    default:
      return null;
  }
}
