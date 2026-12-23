import type { Id } from "@open-space/shared/domain";
import type { BridgeStatus } from "@/features/bridge-connection/domain/connection-state";
import { isWorkedOn, type Task } from "@/features/organisation/domain/task";

/**
 * Tâches en cours dont l'ordinateur n'est plus relié (connexion coupée, en cours, jamais établie,
 * refusée). Calculé côté navigateur, sans écriture serveur pendant la coupure : si l'ordinateur
 * revient, le snapshot dit si la session a survécu ; sinon la réconciliation la déclare perdue.
 */
export function tasksOnDisconnectedComputer(
  status: BridgeStatus,
  tasks: readonly Pick<Task, "id" | "status" | "pendingQuestion">[],
): Id[] {
  if (status === "connected") return [];
  return tasks.filter(isWorkedOn).map((task) => task.id);
}
