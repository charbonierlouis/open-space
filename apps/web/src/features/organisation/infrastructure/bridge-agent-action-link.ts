import {
  AGENT_ACTION_REQUEST_ID_PATTERN,
  isAgentActionKind,
  type AgentAction,
  type AgentActionOutcome,
  type AgentWorkflowContinuation,
  type AgentWorkflowCreation,
  type AgentWorkflowStep,
} from "@open-space/shared/domain";
import type { AgentActionLink, AgentActionRequest } from "../application/agent-action-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

const MAX_ID_LENGTH = 200;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const id = (value: unknown): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH ? value : null;

/** Suite d'une étape (DTO non fiable) : « Terminer » ou une autre étape ; `null` si hors forme. */
function toContinuation(raw: unknown): AgentWorkflowContinuation | null {
  if (!isObject(raw)) return null;
  if (raw.kind === "end") return { kind: "end" };
  if (raw.kind === "step" && typeof raw.stepId === "string") {
    return { kind: "step", stepId: raw.stepId };
  }
  return null;
}

/** Étape d'un brouillon de workflow (DTO non fiable), recopiée champ par champ ; `null` si hors forme. */
function toStep(raw: unknown): AgentWorkflowStep | null {
  if (!isObject(raw)) return null;
  const { id: stepId, title, instructions } = raw;
  const agentId = id(raw.agentId);
  if (typeof stepId !== "string" || typeof title !== "string" || typeof instructions !== "string") {
    return null;
  }
  if (agentId === null) return null;
  const base = { id: stepId, title, instructions, agentId };
  if (raw.type === "work") {
    const next = toContinuation(raw.next);
    return next && { ...base, type: "work", next };
  }
  if (raw.type === "check") {
    const onOk = toContinuation(raw.onOk);
    const onKo = toContinuation(raw.onKo);
    return onOk && onKo && { ...base, type: "check", onOk, onKo };
  }
  return null;
}

/** Brouillon d'un workflow (DTO non fiable) ; `null` si hors forme. Les valeurs sont jugées par le serveur. */
function toWorkflowCreation(raw: Record<string, unknown>): AgentWorkflowCreation | null {
  const { name, description, startStepId, maxLoops } = raw;
  if (typeof name !== "string" || typeof description !== "string") return null;
  if (typeof startStepId !== "string" || typeof maxLoops !== "number") return null;
  if (!Array.isArray(raw.steps)) return null;
  const steps = raw.steps.map(toStep);
  if (steps.some((step) => step === null)) return null;
  return {
    kind: "create_workflow",
    name,
    description,
    steps: steps as AgentWorkflowStep[],
    startStepId,
    maxLoops,
  };
}

/**
 * Action du bridge (DTO non fiable) → action du domaine, recopiée champ par champ ; `null` si elle est
 * hors forme. Les textes viennent du modèle : ils ne sont pas jugés ici (le serveur fait foi) et
 * s'affichent en texte brut.
 */
function toAction(raw: unknown): AgentAction | null {
  if (!isObject(raw) || !isAgentActionKind(raw.kind)) return null;
  if (raw.kind === "create_workflow") return toWorkflowCreation(raw);
  if (raw.kind === "start_workflow") {
    const workflowId = id(raw.workflowId);
    const taskId = id(raw.taskId);
    return workflowId && taskId ? { kind: "start_workflow", workflowId, taskId } : null;
  }
  if (typeof raw.title !== "string") return null;
  if (raw.description !== undefined && typeof raw.description !== "string") return null;
  const agentId = raw.agentId === undefined ? undefined : id(raw.agentId);
  const officeId = raw.officeId === undefined ? undefined : id(raw.officeId);
  const workflowId = raw.workflowId === undefined ? undefined : id(raw.workflowId);
  if (agentId === null || officeId === null || workflowId === null) return null;
  return {
    kind: "create_task",
    title: raw.title,
    ...(raw.description !== undefined && { description: raw.description }),
    ...(agentId !== undefined && { agentId }),
    ...(officeId !== undefined && { officeId }),
    ...(workflowId !== undefined && { workflowId }),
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
