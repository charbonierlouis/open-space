import type { BridgeState } from "@/features/bridge-connection/domain/connection-state";
import type { AgentFlags } from "@/features/office-scene/domain/agent-bubble";
import { hasProject, type Office } from "@/features/organisation/domain/office";
import { isBlockingFailure, type Task } from "@/features/organisation/domain/task";

/**
 * Les états de pastille tirés des tâches, réduits à ce que la scène affiche. Vit dans `src/app` : la
 * composition est seule à connaître les deux contextes.
 */
export function toAgentFlags(
  tasks: readonly Pick<
    Task,
    "agentId" | "status" | "failure" | "officeId" | "pendingQuestion" | "pausedAt"
  >[],
  offices: readonly Pick<Office, "id" | "workingDirectory">[],
  usagePaused: boolean,
  replyingAgentIds: readonly string[] = [],
): Record<string, AgentFlags> {
  const flags: Record<string, AgentFlags> = {};
  const withProject = new Set(offices.filter(hasProject).map((office) => office.id));
  for (const { agentId, status, failure, officeId, pendingQuestion, pausedAt } of tasks) {
    if (agentId === null) continue;
    // « En pause » seulement si la tâche repartira seule à la levée de la limite.
    const resumes = withProject.has(officeId) && (failure === null || !isBlockingFailure(failure));
    const flag: AgentFlags | null =
      status === "in_progress"
        ? pendingQuestion !== null
          ? { question: true }
          : pausedAt !== null
            ? { pausedByUser: true }
            : { working: true }
        : status === "review"
          ? { toReview: true }
          : status === "todo" && usagePaused && resumes
            ? { paused: true }
            : null;
    if (flag) flags[agentId] = { ...flags[agentId], ...flag };
  }
  for (const agentId of replyingAgentIds) {
    flags[agentId] = { ...flags[agentId], replying: true };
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
