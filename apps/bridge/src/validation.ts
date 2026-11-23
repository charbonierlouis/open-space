import {
  APP_COMMAND_TYPES,
  MAX_PERMISSION_MESSAGE_LENGTH,
  type AgentSessionConfig,
  type AppCommand,
  type AppCommandType,
  type ToolApprovalPolicy,
} from "@open-space/shared";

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

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/;
const TOOL_NAME_PATTERN = /^[A-Za-z0-9_]+$/;

/** Liste exhaustive des politiques d'approbation, vérifiée à la compilation. */
const TOOL_APPROVAL_RECORD: Record<ToolApprovalPolicy, true> = {
  ask_always: true,
  auto_read_only: true,
};

function isToolApprovalPolicy(value: unknown): value is ToolApprovalPolicy {
  return typeof value === "string" && Object.hasOwn(TOOL_APPROVAL_RECORD, value);
}

/** Valide la config d'agent embarquée dans `task.assign` (champs superflus retirés). */
function parseAgentSessionConfig(value: unknown): AgentSessionConfig | null {
  if (!isRecord(value)) return null;
  const { id, name, systemPrompt, allowedTools, toolApproval, model } = value;
  if (!isNonEmptyString(id) || !isNonEmptyString(name)) return null;
  if (!isToolApprovalPolicy(toolApproval)) return null;
  if (typeof systemPrompt !== "string" || typeof model !== "string") return null;
  // Modèle : identifiant simple (jamais une option de CLI) ; vide = modèle par défaut.
  if (model !== "" && !MODEL_PATTERN.test(model)) return null;
  // Noms d'outils seulement : pas de règles (`Bash(*)`), virgules ni valeurs commençant par `-`.
  if (
    !Array.isArray(allowedTools) ||
    !allowedTools.every((t) => typeof t === "string" && TOOL_NAME_PATTERN.test(t))
  ) {
    return null;
  }
  return { id, name, systemPrompt, allowedTools: [...allowedTools], toolApproval, model };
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
    case "task.assign": {
      // Validation de forme uniquement : le confinement de workingDirectory à la racine
      // autorisée est fait au moment de l'exécution (voir le contrat dans protocol.ts).
      const agent = parseAgentSessionConfig(data.agent);
      if (
        !isNonEmptyString(data.taskId) ||
        !agent ||
        !isNonEmptyString(data.workingDirectory) ||
        !isNonEmptyString(data.prompt)
      ) {
        return {
          ok: false,
          error: "task.assign : taskId, agent, workingDirectory et prompt requis",
        };
      }
      return {
        ok: true,
        command: {
          type: "task.assign",
          taskId: data.taskId,
          agent,
          workingDirectory: data.workingDirectory,
          prompt: data.prompt,
        },
      };
    }
    case "agent.interrupt":
      if (!isNonEmptyString(data.agentId)) {
        return { ok: false, error: "agent.interrupt : agentId requis" };
      }
      return { ok: true, command: { type: "agent.interrupt", agentId: data.agentId } };
    case "permission.response":
      if (!isNonEmptyString(data.requestId) || typeof data.allow !== "boolean") {
        return { ok: false, error: "permission.response : requestId et allow requis" };
      }
      if (data.message !== undefined && typeof data.message !== "string") {
        return { ok: false, error: "permission.response : message invalide" };
      }
      return {
        ok: true,
        command: {
          type: "permission.response",
          requestId: data.requestId,
          allow: data.allow,
          // Raison de refus coupée (texte libre non fiable transmis à l'agent) ; vide = absente.
          ...(data.message
            ? { message: data.message.slice(0, MAX_PERMISSION_MESSAGE_LENGTH) }
            : {}),
        },
      };
  }
}
