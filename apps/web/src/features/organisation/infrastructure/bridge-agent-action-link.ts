import {
  AGENT_ACTION_REQUEST_ID_PATTERN,
  isAgentActionKind,
  type AgentAction,
  type AgentActionOutcome,
} from "@open-space/shared/domain";
import type { AgentActionLink, AgentActionRequest } from "../application/agent-action-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

const MAX_ID_LENGTH = 200;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;

/**
 * Action du bridge (DTO non fiable) → action du domaine, recopiée champ par champ ; `null` si elle est
 * hors forme. Les textes viennent du modèle : ils ne sont pas jugés ici (le serveur fait foi) et
 * s'affichent en texte brut.
 */
function toAction(raw: unknown): AgentAction | null {
  if (!isObject(raw) || !isAgentActionKind(raw.kind)) return null;
  if (typeof raw.title !== "string") return null;
  if (raw.description !== undefined && typeof raw.description !== "string") return null;
  const agentId = raw.agentId === undefined ? undefined : id(raw.agentId);
  const officeId = raw.officeId === undefined ? undefined : id(raw.officeId);
  if (agentId === null || officeId === null) return null;
  return {
    kind: raw.kind,
    title: raw.title,
    ...(raw.description !== undefined && { description: raw.description }),
    ...(agentId !== undefined && { agentId }),
    ...(officeId !== undefined && { officeId }),
  };
}

/** Événement `agent.action` (DTO) → demande ; `null` si illisible ou sans rapport. */
export function toAgentActionRequest(m: ChannelMessage): AgentActionRequest | null {
  if (m.type !== "agent.action") return null;
  if (typeof m.requestId !== "string" || !AGENT_ACTION_REQUEST_ID_PATTERN.test(m.requestId)) {
    return null;
  }
  const taskId = id(m.taskId);
  const attemptId = id(m.attemptId);
  const agentId = id(m.agentId);
  const action = toAction(m.action);
  if (!taskId || !attemptId || !agentId || !action) return null;
  return { requestId: m.requestId, taskId, attemptId, agentId, action };
}

/**
 * Couche anti-corruption : les actions d'organisation d'un agent, vues à travers le canal vers le
 * bridge. Les événements sont revalidés ; ceux rejoués à la reconnexion passent aussi (le dédoublonnage
 * est celui du cas d'usage, par `requestId`).
 */
export class BridgeAgentActionLink implements AgentActionLink {
  private readonly listeners = new Set<(request: AgentActionRequest) => void>();
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly channel: ChannelLike) {}

  subscribe(listener: (request: AgentActionRequest) => void): () => void {
    this.listeners.add(listener);
    this.unsubscribe ??= this.channel.subscribe((signal) => {
      if (signal.type !== "message") return;
      const request = toAgentActionRequest(signal.message);
      if (request) for (const each of [...this.listeners]) each(request);
    });
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.unsubscribe?.();
        this.unsubscribe = null;
      }
    };
  }

  reply(requestId: string, outcome: AgentActionOutcome): boolean {
    return this.channel.post({ type: "agent.action_result", requestId, outcome });
  }
}
