import {
  MAX_COMPANY_TOOLS,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_LINK_MESSAGE_LENGTH,
  TOOL_ID_PATTERN,
  TOOL_LINK_STATUSES,
  type ToolLinkStatus,
} from "@open-space/shared/domain";
import type { ToolLinkBridge, ToolLinkNotice } from "../application/tool-link-bridge";
import type { ToolRef } from "../domain/tool";
import type { ToolLinkReport } from "../domain/tool-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";
import { toSessionToolRef, toSessionToolRefs } from "./session-tool-ref";

const STATUSES: ReadonlySet<string> = new Set(TOOL_LINK_STATUSES);
const MAX_ID_LENGTH = 200;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** État de liaison d'un outil (DTO non fiable), sinon `null` : l'identifiant et le statut sont revalidés. */
function toReport(entry: unknown): ToolLinkReport | null {
  if (!isObject(entry)) return null;
  const { toolId, status, message } = entry;
  if (typeof toolId !== "string" || toolId.length > MAX_TOOL_ID_LENGTH) return null;
  if (!TOOL_ID_PATTERN.test(toolId)) return null;
  if (typeof status !== "string" || !STATUSES.has(status)) return null;
  return {
    toolId,
    status: status as ToolLinkStatus,
    ...(typeof message === "string" &&
      message !== "" && { message: message.slice(0, MAX_TOOL_LINK_MESSAGE_LENGTH) }),
  };
}

/** Liste d'états : les entrées illisibles sont écartées, la liste est bornée. */
function toReports(value: unknown): ToolLinkReport[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .slice(0, MAX_COMPANY_TOOLS)
    .map(toReport)
    .filter((report): report is ToolLinkReport => report !== null);
}

/** Message du bridge → notice de liaison ; `null` si invalide ou sans rapport avec les outils. */
function toNotice(m: ChannelMessage): ToolLinkNotice | null {
  switch (m.type) {
    case "tool.status": {
      const report = toReport(m);
      return report ? { type: "status", report } : null;
    }
    case "tools.checked": {
      const reports = toReports(m.tools);
      return reports ? { type: "checked", reports } : null;
    }
    case "task.started": {
      const reports = toReports(m.unavailableTools);
      const taskId = m.taskId;
      if (!reports || reports.length === 0) return null;
      if (typeof taskId !== "string" || taskId === "" || taskId.length > MAX_ID_LENGTH) return null;
      return { type: "unavailable", taskId, reports };
    }
    default:
      return null;
  }
}

/**
 * Couche anti-corruption : la liaison des outils, vue à travers le canal vers le bridge
 * (`tool.link`, `tools.check` → `tool.status`, `tools.checked`, `task.started.unavailableTools`).
 * Aucun secret ne passe par ici. Depuis #290 seuls les plugins et le navigateur se relient : les
 * connecteurs sont gérés par Claude Code.
 */
export class BridgeToolLink implements ToolLinkBridge {
  constructor(private readonly channel: ChannelLike) {}

  link(tool: ToolRef): boolean {
    const ref = toSessionToolRef(tool);
    if (ref === null) return false;
    return this.channel.post({ type: "tool.link", tool: ref });
  }

  check(tools: readonly ToolRef[]): boolean {
    const refs = toSessionToolRefs(tools).slice(0, MAX_COMPANY_TOOLS);
    if (refs.length === 0) return true;
    return this.channel.post({ type: "tools.check", tools: refs });
  }

  subscribe(listener: (notice: ToolLinkNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      // Un message rejoué est ancien (instantané d'une session précédente) : jamais un état frais.
      if (signal.replayed) return;
      const notice = toNotice(signal.message);
      if (notice) listener(notice);
    });
  }
}
