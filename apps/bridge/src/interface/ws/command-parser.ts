import { APP_COMMAND_TYPES, type AppCommandType } from "@open-space/shared/contracts";
import {
  ATTEMPT_ID_PATTERN,
  MODEL_ID_PATTERN,
  PAIRING_CODE_PATTERN,
  TOOL_NAME_PATTERN,
  type Id,
  type ToolApprovalPolicy,
} from "@open-space/shared/domain";
import type { AssignTaskCommand } from "../../application/assign-task";
import type { SessionSpec } from "../../domain/sessions/session-spec";

/** Commande de l'app, validée et traduite du DTO en langage du domaine. */
export type ParsedCommand =
  | { kind: "hello"; protocolVersion: number; token: string }
  | { kind: "pair"; protocolVersion: number; code: string }
  | { kind: "listProjects" }
  | { kind: "assign"; command: AssignTaskCommand }
  | { kind: "interrupt"; agentId: Id }
  | { kind: "respond"; requestId: Id; allow: boolean; message?: string };

export type ParseResult =
  | { ok: true; command: ParsedCommand }
  /** `taskId` : tâche visée par la commande invalide, lorsqu'elle est identifiable. */
  | { ok: false; error: string; taskId?: Id };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isAttemptId(value: unknown): value is string {
  return typeof value === "string" && ATTEMPT_ID_PATTERN.test(value);
}

function isCommandType(value: unknown): value is AppCommandType {
  return typeof value === "string" && (APP_COMMAND_TYPES as readonly string[]).includes(value);
}

/** Liste exhaustive des politiques d'approbation, vérifiée à la compilation. */
const TOOL_APPROVAL_RECORD: Record<ToolApprovalPolicy, true> = {
  ask_always: true,
  auto_read_only: true,
};

function isToolApprovalPolicy(value: unknown): value is ToolApprovalPolicy {
  return typeof value === "string" && Object.hasOwn(TOOL_APPROVAL_RECORD, value);
}

/**
 * Valide la config d'agent embarquée dans `task.assign` (champs superflus retirés) et la traduit en
 * spécification de session ; le dossier de travail vient de la commande.
 */
function parseSessionSpec(value: unknown, workingDirectory: string): SessionSpec | null {
  if (!isRecord(value)) return null;
  const { id, name, systemPrompt, allowedTools, toolApproval, model } = value;
  if (!isNonEmptyString(id) || !isNonEmptyString(name)) return null;
  if (!isToolApprovalPolicy(toolApproval)) return null;
  if (typeof systemPrompt !== "string" || typeof model !== "string") return null;
  // Modèle : identifiant simple (jamais une option de CLI) ; vide = modèle par défaut.
  if (model !== "" && !MODEL_ID_PATTERN.test(model)) return null;
  // Noms d'outils seulement : pas de règles (`Bash(*)`), virgules ni valeurs commençant par `-`.
  if (
    !Array.isArray(allowedTools) ||
    !allowedTools.every((t) => typeof t === "string" && TOOL_NAME_PATTERN.test(t))
  ) {
    return null;
  }
  return {
    agentId: id,
    systemPrompt,
    model,
    allowedTools: [...allowedTools],
    toolApproval,
    workingDirectory,
  };
}

/** Valide strictement un message brut reçu de l'app (non fiable) et le traduit en commande applicative. */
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
        command: { kind: "hello", protocolVersion: data.protocolVersion, token: data.token },
      };
    case "app.pair":
      if (typeof data.protocolVersion !== "number" || !Number.isFinite(data.protocolVersion)) {
        return { ok: false, error: "app.pair : protocolVersion invalide" };
      }
      // Forme canonique stricte : c'est à l'app de normaliser la saisie.
      if (typeof data.code !== "string" || !PAIRING_CODE_PATTERN.test(data.code)) {
        return { ok: false, error: "app.pair : code invalide" };
      }
      return {
        ok: true,
        command: { kind: "pair", protocolVersion: data.protocolVersion, code: data.code },
      };
    case "projects.list":
      return { ok: true, command: { kind: "listProjects" } };
    case "ceo.decide":
      // Contrat du protocole v6 (#88) ; la décision du CEO n'est pas encore implémentée ici.
      return { ok: false, error: "ceo.decide : non pris en charge par ce bridge" };
    case "task.assign": {
      // Validation de forme uniquement : le confinement de workingDirectory à la racine
      // autorisée est fait au moment de l'exécution (voir le contrat dans protocol.ts).
      const spec = isNonEmptyString(data.workingDirectory)
        ? parseSessionSpec(data.agent, data.workingDirectory)
        : null;
      // `attemptId` est une valeur non fiable renvoyée à l'app : forme stricte exigée.
      if (isNonEmptyString(data.taskId) && !isAttemptId(data.attemptId)) {
        return {
          ok: false,
          error: "task.assign : attemptId requis (1 à 64 caractères : lettres, chiffres, _ et -)",
          taskId: data.taskId,
        };
      }
      if (
        !isNonEmptyString(data.taskId) ||
        !isAttemptId(data.attemptId) ||
        !spec ||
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
          kind: "assign",
          command: { taskId: data.taskId, attemptId: data.attemptId, prompt: data.prompt, spec },
        },
      };
    }
    case "agent.interrupt":
      if (!isNonEmptyString(data.agentId)) {
        return { ok: false, error: "agent.interrupt : agentId requis" };
      }
      return { ok: true, command: { kind: "interrupt", agentId: data.agentId } };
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
          kind: "respond",
          requestId: data.requestId,
          allow: data.allow,
          // Raison de refus : texte libre non fiable (coupé par le dispatcher) ; vide = absente.
          ...(data.message ? { message: data.message } : {}),
        },
      };
  }
}
