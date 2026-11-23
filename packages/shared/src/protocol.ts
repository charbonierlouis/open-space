/**
 * Protocole d'échange entre l'app web (navigateur) et le bridge local, via WebSocket.
 * Chaque message est un objet JSON discriminé par son champ `type`.
 */
import type { AgentActivity, Id } from "./models";

export const PROTOCOL_VERSION = 1;

/** Port par défaut du serveur WebSocket du bridge (localhost uniquement). */
export const DEFAULT_BRIDGE_PORT = 4317;

/** Messages envoyés par le bridge vers l'app. */
export type BridgeEvent =
  | { type: "bridge.hello"; protocolVersion: number; bridgeVersion: string }
  | { type: "agent.status"; agentId: Id; activity: AgentActivity; detail?: string }
  | { type: "agent.tool_use"; agentId: Id; tool: string; input: unknown }
  | { type: "agent.message"; agentId: Id; text: string }
  | {
      type: "permission.request";
      requestId: Id;
      agentId: Id;
      tool: string;
      input: unknown;
    }
  | { type: "task.completed"; taskId: Id; agentId: Id; result: string }
  | { type: "error"; message: string };

/** Commandes envoyées par l'app vers le bridge. */
export type AppCommand =
  | { type: "app.hello"; protocolVersion: number; token: string }
  | { type: "task.assign"; taskId: Id; agentId: Id; prompt: string }
  | { type: "agent.interrupt"; agentId: Id }
  | { type: "permission.response"; requestId: Id; allow: boolean };

export type BridgeEventType = BridgeEvent["type"];
export type AppCommandType = AppCommand["type"];
