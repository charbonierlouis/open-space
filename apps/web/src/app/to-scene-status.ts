import type { BridgeState } from "@/features/bridge-connection/domain/connection-state";
import type { AgentFlags } from "@/features/office-scene/domain/agent-bubble";
import type { Task } from "@/features/organisation/domain/task";

/**
 * Les états de pastille tirés des tâches, réduits à ce que la scène affiche. Vit dans `src/app` : la
 * composition est seule à connaître les deux contextes.
 */
export function toAgentFlags(
  tasks: readonly Pick<Task, "agentId" | "status">[],
  usagePaused: boolean,
): Record<string, AgentFlags> {
  const flags: Record<string, AgentFlags> = {};
  for (const { agentId, status } of tasks) {
    if (agentId === null) continue;
    const flag: AgentFlags | null =
      status === "in_progress"
        ? { working: true }
        : status === "review"
          ? { toReview: true }
          : status === "todo" && usagePaused
            ? { paused: true }
            : null;
    if (flag) flags[agentId] = { ...flags[agentId], ...flag };
  }
  return flags;
}

/**
 * L'ordinateur n'est plus relié : connexion perdue ou refusée, y compris pendant les nouvelles
 * tentatives (la pastille ne clignote pas). Rien au premier chargement, ni sans liaison demandée.
 */
export function isBridgeOffline({ status, attempt }: Pick<BridgeState, "status" | "attempt">) {
  if (status === "connected" || status === "idle") return false;
  return status !== "connecting" || attempt > 0;
}
