import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import type { TaskUsage } from "@open-space/shared/domain";
import { isNotSignedInText, NOT_SIGNED_IN_MESSAGE } from "../../domain/sessions/not-signed-in";
import type { SessionMessage, ToolResult } from "../../domain/sessions/session-message";
import type { LimitKind, LimitReading, LimitStatus } from "../../domain/usage/claude-usage";

/** Aplatit le contenu d'un bloc `tool_result` (chaîne ou blocs) en texte. */
export function flattenToolResultContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: unknown) => {
      if (typeof block !== "object" || block === null) return "";
      const { type, text } = block as { type?: unknown; text?: unknown };
      if (type === "text" && typeof text === "string") return text;
      return typeof type === "string" ? `[${type}]` : "";
    })
    .filter((part) => part !== "")
    .join("\n");
}

/** Mémoire d'un flux : dernière fenêtre refusée vue, pour qualifier la coupure qui suit (#15). */
export interface RateLimitState {
  limiting?: LimitReading;
}

const LIMIT_OF_WINDOW: Record<string, LimitKind> = {
  five_hour: "five_hour",
  seven_day: "seven_day",
  seven_day_opus: "seven_day_scoped",
  seven_day_sonnet: "seven_day_scoped",
  seven_day_overage_included: "seven_day_scoped",
};

const STATUSES: readonly string[] = ["allowed", "allowed_warning", "rejected"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Une limite lue défensivement : nombres finis et statuts connus seulement. */
function readLimit(limit: LimitKind, source: Record<string, unknown>): LimitReading {
  const { utilization, resetsAt, status } = source;
  return {
    limit,
    ...(typeof utilization === "number" && Number.isFinite(utilization) ? { utilization } : {}),
    ...(typeof resetsAt === "number" && Number.isFinite(resetsAt) ? { resetsAt } : {}),
    ...(typeof status === "string" && STATUSES.includes(status)
      ? { status: status as LimitStatus }
      : {}),
  };
}

/**
 * Limites d'un `rate_limit_info` : `unifiedWindows` (champ interne non documenté, lu seulement à
 * titre de bonus) puis la fenêtre limitante, en dernier pour que son statut l'emporte. `overage`
 * n'est pas une fenêtre de limite : ignoré.
 */
function readRateLimitInfo(info: unknown): LimitReading[] {
  if (!isRecord(info)) return [];
  const readings: LimitReading[] = [];
  if (isRecord(info.unifiedWindows)) {
    for (const [name, window] of Object.entries(info.unifiedWindows)) {
      const limit = LIMIT_OF_WINDOW[name];
      if (limit !== undefined && isRecord(window)) readings.push(readLimit(limit, window));
    }
  }
  const limit =
    typeof info.rateLimitType === "string" ? LIMIT_OF_WINDOW[info.rateLimitType] : undefined;
  if (limit !== undefined) readings.push(readLimit(limit, info));
  return readings;
}

function mapRateLimitEvent(message: SDKMessage, state: RateLimitState): SessionMessage[] {
  const info = (message as { rate_limit_info?: unknown }).rate_limit_info;
  const readings = readRateLimitInfo(info);
  const own = readings.at(-1);
  if (isRecord(info) && info.status === "rejected" && own && info.rateLimitType !== undefined) {
    state.limiting = own;
  }
  return readings.length > 0 ? [{ kind: "rate_limit", readings }] : [];
}

/**
 * Coupure par la limite : la fenêtre refusée puis la fin de tâche `usage_limit`. Sans indication
 * d'abonnement (`rate_limit_info` du message, ou fenêtre refusée vue dans le flux), l'erreur
 * `rate_limit` peut être un simple 429 (débit d'une clé d'API) : rien n'est inventé, `null`.
 */
function mapRateLimitError(message: SDKMessage, state: RateLimitState): SessionMessage[] | null {
  const fromInfo = readRateLimitInfo((message as { rate_limit_info?: unknown }).rate_limit_info).at(
    -1,
  );
  const known = fromInfo ?? state.limiting;
  if (!known) return null;
  return [
    { kind: "rate_limit", readings: [{ ...known, status: "rejected" }] },
    { kind: "failed", reason: "usage_limit", message: "limite d'utilisation atteinte" },
  ];
}

/**
 * Traduit un message du SDK en messages de session du domaine (aucun, un ou plusieurs). Les
 * messages produits à l'intérieur d'un sous-agent (`parent_tool_use_id`) ne sont pas les actions de
 * l'agent lui-même : ignorés (l'appel de l'outil Task/Agent est déjà relayé).
 */
export function mapSdkMessage(
  message: SDKMessage,
  rateLimits: RateLimitState = {},
): SessionMessage[] {
  if (
    (message.type === "assistant" || message.type === "user") &&
    message.parent_tool_use_id !== null &&
    message.parent_tool_use_id !== undefined
  ) {
    return [];
  }
  if (message.type === "rate_limit_event") return mapRateLimitEvent(message, rateLimits);
  if (message.type === "assistant" && message.error === "rate_limit") {
    const limited = mapRateLimitError(message, rateLimits);
    if (limited) return limited;
  }
  if (message.type === "assistant") return mapAssistant(message);
  if (message.type === "user") return mapUser(message);
  if (message.type === "result") return [mapResult(message)];
  return [];
}

function mapAssistant(message: Extract<SDKMessage, { type: "assistant" }>): SessionMessage[] {
  const out: SessionMessage[] = [];
  for (const block of message.message.content as unknown as Array<Record<string, unknown>>) {
    if (block.type === "text" && typeof block.text === "string") {
      out.push({ kind: "text", text: block.text });
    } else if (block.type === "tool_use" && typeof block.id === "string") {
      out.push({
        kind: "tool_use",
        toolUseId: block.id,
        tool: String(block.name),
        input: block.input,
      });
    }
    // Les blocs `thinking` ne sont volontairement pas transmis.
  }
  return out;
}

function mapUser(message: Extract<SDKMessage, { type: "user" }>): SessionMessage[] {
  const content: unknown = message.message.content;
  if (!Array.isArray(content)) return [];
  const results: ToolResult[] = [];
  for (const block of content as Array<Record<string, unknown>>) {
    if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") continue;
    results.push({
      toolUseId: block.tool_use_id,
      isError: block.is_error === true,
      content: flattenToolResultContent(block.content),
    });
  }
  return results.length > 0 ? [{ kind: "tool_results", results }] : [];
}

/** Texte d'erreur d'un résultat du SDK (pour le reconnaître, jamais pour l'afficher tel quel). */
export function resultErrorDetail(message: Extract<SDKMessage, { type: "result" }>): string {
  return message.subtype === "success"
    ? message.result
    : message.errors?.join(" ; ") || message.subtype;
}

function mapResult(message: Extract<SDKMessage, { type: "result" }>): SessionMessage {
  const usage: TaskUsage = {
    inputTokens: message.usage?.input_tokens ?? 0,
    outputTokens: message.usage?.output_tokens ?? 0,
    cacheReadInputTokens: message.usage?.cache_read_input_tokens ?? 0,
    cacheCreationInputTokens: message.usage?.cache_creation_input_tokens ?? 0,
    costUsd: message.total_cost_usd ?? 0,
    durationMs: message.duration_ms ?? 0,
    numTurns: message.num_turns ?? 0,
  };
  if (message.subtype === "success" && !message.is_error) {
    return { kind: "completed", result: message.result, usage };
  }
  if (message.subtype === "error_max_turns") {
    return {
      kind: "failed",
      reason: "max_turns",
      message: "nombre maximal de tours atteint",
      usage,
    };
  }
  const detail = resultErrorDetail(message);
  // Identifiants absents ou refusés : message du bridge, jamais l'erreur brute (#216).
  if (isNotSignedInText(detail)) {
    return { kind: "failed", reason: "not_signed_in", message: NOT_SIGNED_IN_MESSAGE, usage };
  }
  return {
    kind: "failed",
    reason: "execution_error",
    message: detail || "erreur d'exécution",
    usage,
  };
}
