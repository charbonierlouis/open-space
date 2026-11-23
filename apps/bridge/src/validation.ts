import { APP_COMMAND_TYPES, type AppCommand, type AppCommandType } from "@open-space/shared";

export type ParseResult = { ok: true; command: AppCommand } | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isCommandType(value: unknown): value is AppCommandType {
  return typeof value === "string" && (APP_COMMAND_TYPES as readonly string[]).includes(value);
}

/** Valide strictement un message brut reçu de l'app (non fiable) et renvoie une AppCommand typée. */
export function parseAppCommand(raw: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "JSON invalide" };
  }
  if (!isRecord(data)) return { ok: false, error: "le message doit être un objet JSON" };
  if (!isCommandType(data.type)) return { ok: false, error: "type de commande inconnu" };

  switch (data.type) {
    case "app.hello":
      if (typeof data.protocolVersion !== "number" || !Number.isFinite(data.protocolVersion)) {
        return { ok: false, error: "app.hello : protocolVersion invalide" };
      }
      if (typeof data.token !== "string") return { ok: false, error: "app.hello : token invalide" };
      return {
        ok: true,
        command: { type: "app.hello", protocolVersion: data.protocolVersion, token: data.token },
      };
    case "task.assign":
      if (
        !isNonEmptyString(data.taskId) ||
        !isNonEmptyString(data.agentId) ||
        !isNonEmptyString(data.prompt)
      ) {
        return { ok: false, error: "task.assign : taskId, agentId et prompt requis" };
      }
      return {
        ok: true,
        command: {
          type: "task.assign",
          taskId: data.taskId,
          agentId: data.agentId,
          prompt: data.prompt,
        },
      };
    case "agent.interrupt":
      if (!isNonEmptyString(data.agentId)) {
        return { ok: false, error: "agent.interrupt : agentId requis" };
      }
      return { ok: true, command: { type: "agent.interrupt", agentId: data.agentId } };
    case "permission.response":
      if (!isNonEmptyString(data.requestId) || typeof data.allow !== "boolean") {
        return { ok: false, error: "permission.response : requestId et allow requis" };
      }
      return {
        ok: true,
        command: { type: "permission.response", requestId: data.requestId, allow: data.allow },
      };
  }
}
