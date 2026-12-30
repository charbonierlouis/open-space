import type { BridgeEvent } from "@open-space/shared/contracts";
import {
  AGENT_QUESTIONS_PROTOCOL_VERSION,
  agentActionProtocolVersion,
  CLAUDE_LOGIN_PROTOCOL_VERSION,
  CLAUDE_USAGE_PROTOCOL_VERSION,
  CONNECTOR_TRUST_PROTOCOL_VERSION,
  TASK_MESSAGE_PROTOCOL_VERSION,
  TASK_PAUSE_PROTOCOL_VERSION,
} from "@open-space/shared/domain";

type TaskFailed = Extract<BridgeEvent, { type: "task.failed" }>;

/** `usage_limit` n'existe qu'à partir de la version 14 : un site plus ancien y voit une erreur d'exécution. */
function downgradeFailure(event: TaskFailed): TaskFailed {
  return event.reason === "usage_limit" ? { ...event, reason: "execution_error" } : event;
}

/** Adaptation à une version antérieure à `CLAUDE_USAGE_PROTOCOL_VERSION` (14). */
function adaptForClaudeUsage(event: BridgeEvent): BridgeEvent | null {
  switch (event.type) {
    case "claude.usage":
      return null;
    case "task.failed":
      return downgradeFailure(event);
    case "bridge.snapshot":
      return event.finished.some((f) => f.type === "task.failed" && f.reason === "usage_limit")
        ? {
            ...event,
            finished: event.finished.map((f) =>
              f.type === "task.failed" ? downgradeFailure(f) : f,
            ),
          }
        : event;
    default:
      return event;
  }
}

/** `not_signed_in` n'existe qu'à partir de la version 25 : avant, `execution_error` avec le même `message`. */
function downgradeNotSignedIn<E extends { reason: string }>(event: E): E {
  return event.reason === "not_signed_in" ? { ...event, reason: "execution_error" } : event;
}

/** Adaptation à une version antérieure à `CLAUDE_LOGIN_PROTOCOL_VERSION` (25). */
function adaptForClaudeLogin(event: BridgeEvent): BridgeEvent {
  switch (event.type) {
    case "task.failed":
    case "ceo.failed":
    case "ceo.chat_failed":
      return downgradeNotSignedIn(event);
    case "bridge.snapshot":
      return event.finished.some((f) => f.type === "task.failed" && f.reason === "not_signed_in")
        ? {
            ...event,
            finished: event.finished.map((f) =>
              f.type === "task.failed" ? downgradeNotSignedIn(f) : f,
            ),
          }
        : event;
    default:
      return event;
  }
}

/** `autoAllowed` n'existe qu'à partir de `CONNECTOR_TRUST_PROTOCOL_VERSION` (28) : retiré avant. */
function adaptForConnectorTrust(event: BridgeEvent): BridgeEvent {
  if (event.type !== "connectors.listed" || event.state !== "ok") return event;
  return {
    ...event,
    connectors: event.connectors.map((connector) => {
      const copy = { ...connector };
      delete copy.autoAllowed;
      return copy;
    }),
  };
}

/**
 * `task.question` n'existe qu'à partir de `AGENT_QUESTIONS_PROTOCOL_VERSION` (32) : rien n'est envoyé
 * avant, et le rejeu de `bridge.snapshot` en est débarrassé.
 */
function adaptForQuestions(event: BridgeEvent): BridgeEvent | null {
  if (event.type === "task.question") return null;
  if (event.type !== "bridge.snapshot") return event;
  const finished = event.finished.filter((f) => f.type !== "task.question");
  return finished.length === event.finished.length ? event : { ...event, finished };
}

/**
 * La pause (#422) n'existe qu'à partir de `TASK_PAUSE_PROTOCOL_VERSION` (35). Avant, une tâche en pause
 * figure dans `running`, au repos : le site la croirait sinon perdue et la relancerait.
 */
function adaptForPause(event: BridgeEvent): BridgeEvent | null {
  switch (event.type) {
    case "task.paused":
    case "task.resumed":
    case "task.control_rejected":
      return null;
    case "bridge.snapshot": {
      if (event.paused === undefined) return event;
      const { paused, ...snapshot } = event;
      const idle = paused.map((task) => ({ ...task, activity: "idle" as const }));
      return { ...snapshot, running: [...snapshot.running, ...idle] };
    }
    default:
      return event;
  }
}

/**
 * Adapte un événement à la version de protocole négociée par UNE connexion (#15) :
 *  - `claude.usage` n'est envoyé qu'à partir de `CLAUDE_USAGE_PROTOCOL_VERSION` (`null` : rien à
 *    envoyer) et `task.failed` `usage_limit` devient `execution_error` avant (y compris dans le
 *    rejeu de `bridge.snapshot`) ;
 *  - `not_signed_in` (#216) n'existe qu'à partir de `CLAUDE_LOGIN_PROTOCOL_VERSION` : avant, c'est
 *    `execution_error` avec le même `message` (`task.failed`, rejeu de `bridge.snapshot`,
 *    `ceo.failed`, `ceo.chat_failed`).
 *  - `agent.action` (#212, #213) n'est envoyé qu'à partir de `agentActionProtocolVersion(action)` : 23,
 *    ou 24 pour une action de workflow ou un `create_task` avec `workflowId` (`null` avant).
 *  - `autoAllowed` (#297) de `connectors.listed` n'est envoyé qu'à partir de
 *    `CONNECTOR_TRUST_PROTOCOL_VERSION` (28) : retiré de chaque connecteur avant.
 *  - `task.question` (#326) n'est envoyé (et rejoué) qu'à partir de
 *    `AGENT_QUESTIONS_PROTOCOL_VERSION` (32).
 *  - `task.message_status` (#420) n'est envoyé qu'à partir de `TASK_MESSAGE_PROTOCOL_VERSION` (34).
 *  - la pause (#422) n'existe qu'à partir de `TASK_PAUSE_PROTOCOL_VERSION` (35) : avant, une tâche en
 *    pause est montrée « en cours » dans `bridge.snapshot`.
 * L'événement d'origine, partagé entre connexions, n'est jamais modifié.
 */
export function adaptForProtocol(source: BridgeEvent, protocolVersion: number): BridgeEvent | null {
  const event = protocolVersion >= TASK_PAUSE_PROTOCOL_VERSION ? source : adaptForPause(source);
  if (event === null) return null;
  // `agent.action` n'est jamais envoyé à une connexion plus ancienne que la version de son action.
  if (event.type === "agent.action" && protocolVersion < agentActionProtocolVersion(event.action)) {
    return null;
  }
  if (event.type === "task.message_status" && protocolVersion < TASK_MESSAGE_PROTOCOL_VERSION) {
    return null;
  }
  const known =
    protocolVersion >= AGENT_QUESTIONS_PROTOCOL_VERSION ? event : adaptForQuestions(event);
  if (known === null) return null;
  const current =
    protocolVersion >= CLAUDE_USAGE_PROTOCOL_VERSION ? known : adaptForClaudeUsage(known);
  if (current === null) return null;
  const login =
    protocolVersion >= CLAUDE_LOGIN_PROTOCOL_VERSION ? current : adaptForClaudeLogin(current);
  return protocolVersion >= CONNECTOR_TRUST_PROTOCOL_VERSION
    ? login
    : adaptForConnectorTrust(login);
}
