import type { BridgeEvent } from "@open-space/shared/contracts";
import { neutralizeControlCharacters } from "../../domain/text/neutralize";
import { shortenSummary, summarizeToolInput } from "../../domain/sessions/tool-target";

const short = shortenSummary;

/**
 * Formate un événement en une ligne de log lisible (`[agent-1] tool_use Read src/a.ts`), ou
 * `null` pour les événements trop bavards (heartbeat) ou sans intérêt. Jamais de dump complet.
 */
export function formatEventLog(event: BridgeEvent): string | null {
  const line = formatRawEventLog(event);
  // Identifiants et textes viennent de la page ou du modèle : jamais de séquence de contrôle (ANSI)
  // dans le terminal du bridge, où s'affichent aussi les demandes de liaison.
  return line === null ? null : neutralizeControlCharacters(line);
}

function formatRawEventLog(event: BridgeEvent): string | null {
  switch (event.type) {
    case "bridge.snapshot":
      return `[bridge] snapshot : ${event.running.length} en cours (capacité ${event.capacity}), ${event.finished.length} fin(s) récente(s)`;
    case "agent.status":
      return `[${event.agentId}] status ${event.activity}${event.detail ? ` ${short(event.detail)}` : ""}`;
    case "agent.tool_use":
      return `[${event.agentId}] tool_use ${event.tool} ${summarizeToolInput(event.input, event.tool)}`.trimEnd();
    case "agent.tool_result":
      return `[${event.agentId}] tool_result ${event.isError ? "erreur " : ""}${short(event.content)}`.trimEnd();
    case "agent.message":
      return `[${event.agentId}] message ${short(event.text)}`;
    case "permission.request":
      return `[${event.agentId}] permission.request ${event.taskId} ${event.tool} : ${short(event.title)}`;
    case "permission.resolved":
      return `[${event.agentId}] permission.resolved ${event.taskId} ${event.outcome}`;
    case "task.started":
      return `[${event.agentId}] task.started ${event.taskId}`;
    case "task.rejected":
      return `[${event.agentId}] task.rejected ${event.taskId} ${event.reason} : ${short(event.message)}`;
    case "task.completed":
      return `[${event.agentId}] task.completed ${event.taskId} (${event.usage.numTurns} tours, ${event.usage.costUsd.toFixed(4)} $)`;
    case "task.failed":
      return `[${event.agentId}] task.failed ${event.taskId} ${event.reason} : ${short(event.message)}`;
    // Jamais le texte de la question : il est destiné à l'app.
    case "task.question":
      return `[${event.agentId}] task.question ${event.taskId}`;
    case "task.paused":
    case "task.resumed":
      return `[${event.agentId}] ${event.type} ${event.taskId}`;
    case "task.control_rejected":
      return `[bridge] task.${event.command} refusée ${event.taskId} ${event.reason}`;
    // Jamais le texte du message : il appartient à l'utilisateur.
    case "task.message_status":
      return event.status === "rejected"
        ? `[bridge] task.message_status ${event.taskId} ${event.messageId} rejected ${event.reason}`
        : `[${event.agentId}] task.message_status ${event.taskId} ${event.messageId} ${event.status}`;
    // Jamais le texte du modèle (justification, rôle) : seulement la sorte et l'agent choisi.
    case "ceo.thinking":
      return `[ceo] thinking ${event.taskId} (${event.requestId})`;
    case "ceo.decided":
      return `[ceo] decided ${event.taskId} ${event.decision.kind}${event.decision.kind === "assign" ? ` ${event.decision.agentId}` : ""}`;
    case "ceo.failed":
      return `[ceo] failed ${event.taskId} ${event.reason} : ${short(event.message)}`;
    // Identifiant et état seulement : le message est destiné à l'app, pas au journal.
    case "tool.status":
      return `[tools] tool.status ${event.toolId} ${event.status}`;
    // Sorte, issue, raison, cible et URL affichable : jamais une valeur saisie (seulement sa longueur).
    // `browser.state` : l'état seulement (le message est destiné à l'app). `browser.frame` : jamais
    // journalisée (image).
    case "browser.action":
      return [
        `[${event.agentId}] browser.action ${event.kind} ${event.outcome}`,
        event.sensitive,
        event.typedLength === undefined ? undefined : `(${event.typedLength} car.)`,
        event.target,
        short(event.url),
      ]
        .filter((part) => part !== undefined && part !== "")
        .join(" ");
    case "browser.state":
      return `[${event.agentId}] browser.state ${event.state}`;
    case "error":
      return `[${event.agentId ?? "bridge"}] error ${short(event.message)}`;
    default:
      return null;
  }
}
