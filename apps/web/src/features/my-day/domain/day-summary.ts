import { startOfDay, startOfPreviousDay } from "./day";

/** Ce que « Ma journée » retient d'une entrée du journal d'activité (déjà revalidée). */
export interface JournalRecord {
  readonly at: number;
  readonly kind: string;
  readonly taskId: string | null;
  readonly agentId: string | null;
}

/** Travail d'un agent aujourd'hui et sa part de la journée. */
export interface AgentShare {
  readonly agentId: string;
  readonly workMs: number;
  /** Part du temps de travail du jour, entier ; la somme des parts vaut 100. */
  readonly sharePercent: number;
}

export interface DaySummary {
  readonly finishedToday: number;
  readonly finishedYesterday: number;
  /** Temps de travail du jour (sessions des agents), en ms. */
  readonly workMs: number;
  /** Du plus au moins sollicité. */
  readonly byAgent: readonly AgentShare[];
}

/** Entrées qui terminent une session d'un agent (réussie ou non). */
const SESSION_ENDS: ReadonlySet<string> = new Set([
  "task.completed",
  "task.failed",
  "task.question",
  // En pause (#423), personne ne travaille ; la reprise ouvre une nouvelle session.
  "task.paused",
  "task.lost",
  "task.reset",
]);

/** Parts entières dont la somme vaut 100 (méthode du plus grand reste). */
function sharesOf(works: ReadonlyArray<readonly [string, number]>): AgentShare[] {
  const total = works.reduce((sum, [, ms]) => sum + ms, 0);
  if (total === 0) return [];
  const rows = works.map(([agentId, workMs]) => {
    const exact = (workMs / total) * 100;
    return { agentId, workMs, floor: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let missing = 100 - rows.reduce((sum, row) => sum + row.floor, 0);
  const bonus = new Set<string>();
  for (const row of [...rows].sort((a, b) => b.rest - a.rest)) {
    if (missing === 0) break;
    bonus.add(row.agentId);
    missing -= 1;
  }
  return rows
    .map((row) => ({
      agentId: row.agentId,
      workMs: row.workMs,
      sharePercent: row.floor + (bonus.has(row.agentId) ? 1 : 0),
    }))
    .sort((a, b) => b.workMs - a.workMs || (a.agentId < b.agentId ? -1 : 1));
}

/**
 * Résumé de la journée à partir du journal d'activité : tâches finies aujourd'hui et hier, temps de
 * travail (chaque démarrage jusqu'à la fin de la même tâche, borné à minuit ; une session encore
 * en cours compte jusqu'à `now`, une session sans fin ni vie est ignorée) et part de chaque agent.
 * Pas de budget ni de dollars : « utilisation » = part du temps de travail.
 */
export function summariseDay(
  records: readonly JournalRecord[],
  now: number,
  runningTaskIds: readonly string[],
): DaySummary {
  const today = startOfDay(now);
  const yesterday = startOfPreviousDay(now);
  const sorted = [...records].sort((a, b) => a.at - b.at);

  let finishedToday = 0;
  let finishedYesterday = 0;
  const open = new Map<string, JournalRecord>();
  const work = new Map<string, number>();
  const addWork = (start: JournalRecord, end: number) => {
    const from = Math.max(start.at, today);
    const to = Math.min(end, now);
    if (start.agentId === null || to <= from) return;
    work.set(start.agentId, (work.get(start.agentId) ?? 0) + (to - from));
  };

  for (const record of sorted) {
    if (record.kind === "task.completed") {
      if (record.at >= today) finishedToday += 1;
      else if (record.at >= yesterday) finishedYesterday += 1;
    }
    if (record.taskId === null) continue;
    if (record.kind === "task.started" || record.kind === "task.resumed")
      open.set(record.taskId, record);
    else if (SESSION_ENDS.has(record.kind)) {
      const start = open.get(record.taskId);
      if (start) addWork(start, record.at);
      open.delete(record.taskId);
    }
  }
  for (const [taskId, start] of open) {
    if (runningTaskIds.includes(taskId)) addWork(start, now);
  }

  const byAgent = sharesOf([...work.entries()]);
  return {
    finishedToday,
    finishedYesterday,
    workMs: byAgent.reduce((sum, agent) => sum + agent.workMs, 0),
    byAgent,
  };
}

/** Travail et part d'un agent aujourd'hui ; `null` s'il n'a pas travaillé. */
export function agentDay(
  summary: DaySummary,
  agentId: string,
): { workMs: number; sharePercent: number } | null {
  const share = summary.byAgent.find((agent) => agent.agentId === agentId);
  return share ? { workMs: share.workMs, sharePercent: share.sharePercent } : null;
}
