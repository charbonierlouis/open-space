import {
  CEO_FAILURE_REASONS,
  CEO_REQUEST_ID_PATTERN,
  MAX_CEO_REASON_LENGTH,
  MAX_CEO_REFORMULATED_PROMPT_LENGTH,
  MAX_CEO_SUGGESTED_ROLE_LENGTH,
  type CeoDecision,
  type CeoFailureReason,
} from "@open-space/shared/domain";
import type {
  CeoDecideRequest,
  CeoDecisionLink,
  CeoNotice,
} from "../application/ceo-decision-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

const MAX_ID_LENGTH = 200;
const MAX_MESSAGE_LENGTH = 500;
const FAILURE_REASONS: ReadonlySet<string> = new Set(CEO_FAILURE_REASONS);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;
const requestId = (value: unknown): string | null =>
  typeof value === "string" && CEO_REQUEST_ID_PATTERN.test(value) ? value : null;

/** Texte non vide après rognage et dans la borne, sinon `null`. */
function boundedText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= max ? text : null;
}

/** Décision du bridge (DTO non fiable) → décision du domaine ; `null` si elle est hors schéma. */
function toDecision(value: unknown): CeoDecision | null {
  if (!isObject(value)) return null;
  const reason = boundedText(value.reason, MAX_CEO_REASON_LENGTH);
  if (reason === null) return null;
  if (value.kind === "hire") {
    const suggestedRole = boundedText(value.suggestedRole, MAX_CEO_SUGGESTED_ROLE_LENGTH);
    return suggestedRole === null ? null : { kind: "hire", suggestedRole, reason };
  }
  if (value.kind !== "assign") return null;
  const agentId = id(value.agentId);
  if (agentId === null) return null;
  const raw = value.reformulatedPrompt;
  if (raw === undefined || raw === null) return { kind: "assign", agentId, reason };
  if (typeof raw !== "string" || raw.trim().length > MAX_CEO_REFORMULATED_PROMPT_LENGTH) {
    return null;
  }
  const prompt = raw.trim();
  return prompt === ""
    ? { kind: "assign", agentId, reason }
    : { kind: "assign", agentId, reason, reformulatedPrompt: prompt };
}

/**
 * Message du bridge (DTO) → notice ; `null` si illisible ou sans rapport avec le CEO. Une décision
 * hors schéma ne casse rien : elle devient un échec `invalid_decision` (retour au choix manuel).
 */
export function toCeoNotice(m: ChannelMessage): CeoNotice | null {
  if (m.type !== "ceo.thinking" && m.type !== "ceo.decided" && m.type !== "ceo.failed") {
    return null;
  }
  const request = requestId(m.requestId);
  const taskId = id(m.taskId);
  if (request === null || taskId === null) return null;
  switch (m.type) {
    case "ceo.thinking":
      return { type: "thinking", requestId: request, taskId };
    case "ceo.decided": {
      const decision = toDecision(m.decision);
      return decision
        ? { type: "decided", requestId: request, taskId, decision }
        : {
            type: "failed",
            requestId: request,
            taskId,
            reason: "invalid_decision",
            message: "Réponse du CEO illisible.",
          };
    }
    case "ceo.failed": {
      const known = typeof m.reason === "string" && FAILURE_REASONS.has(m.reason);
      return {
        type: "failed",
        requestId: request,
        taskId,
        reason: known ? (m.reason as CeoFailureReason) : "execution_error",
        message: typeof m.message === "string" ? m.message.slice(0, MAX_MESSAGE_LENGTH) : "",
      };
    }
  }
}

/** Couche anti-corruption : la décision du CEO, vue à travers le canal vers le bridge. */
export class BridgeCeoDecisionLink implements CeoDecisionLink {
  constructor(private readonly channel: ChannelLike) {}

  subscribe(listener: (notice: CeoNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      // Un message rejoué est ancien : une décision ne se rejoue jamais.
      if (signal.replayed) return;
      const notice = toCeoNotice(signal.message);
      if (notice) listener(notice);
    });
  }

  decide(request: CeoDecideRequest): boolean {
    return this.channel.post({ type: "ceo.decide", ...request });
  }
}
