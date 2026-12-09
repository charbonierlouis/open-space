import type { TaskCeoDecision } from "./task";

/**
 * Nombre de tâches réparties aujourd'hui (#89) : celles dont la décision du CEO (#88) date du jour
 * local de `now`, que l'agent ait été choisi par le CEO ou par l'utilisateur à sa place (la tâche est
 * passée par le CEO dans les deux cas). Affiché sur l'écran mural de son bureau.
 */
export function countDistributedToday(
  tasks: readonly { readonly ceoDecision: Pick<TaskCeoDecision, "decidedAt"> | null }[],
  now: number,
): number {
  const day = new Date(now);
  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  return tasks.filter(
    ({ ceoDecision }) =>
      ceoDecision !== null && ceoDecision.decidedAt >= start && ceoDecision.decidedAt < end,
  ).length;
}
