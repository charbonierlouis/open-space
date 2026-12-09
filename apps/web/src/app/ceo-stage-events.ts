import {
  IDLE_CEO_STAGE,
  type CeoStage,
  type CeoStageEvent,
} from "@/features/office-scene/domain/ceo-stage";

/**
 * Vue minimale des décisions du CEO (#88) dont la scène a besoin : la phase de chaque demande, et
 * l'agent choisi quand il y en a un (`decision.agentId` pour une proposition, `agentId` une fois la
 * tâche confiée). Structurelle : Organisation et la scène ne se connaissent pas, seule cette
 * composition connaît les deux.
 */
export type CeoRequestsSnapshot = Readonly<
  Record<
    string,
    { readonly phase: string; readonly agentId?: string; readonly decision?: { agentId: string } }
  >
>;

export const isThinking = (snapshot: CeoRequestsSnapshot): boolean =>
  Object.values(snapshot).some((entry) => entry.phase === "thinking");

/** Les phases où le CEO vient de choisir un agent : la proposition, ou la tâche confiée sans validation. */
const DECIDED_PHASES = ["proposal", "assigning", "assigned"];

/**
 * Événements d'animation du CEO entre deux états de ses décisions. Une décision n'anime que si on l'a
 * vue réfléchir : une proposition déjà là au chargement, ou sa validation par l'utilisateur, ne
 * rejouent pas le geste.
 */
export function ceoStageEvents(
  previous: CeoRequestsSnapshot,
  next: CeoRequestsSnapshot,
): CeoStageEvent[] {
  const events: CeoStageEvent[] = [];
  let decided = false;
  for (const [taskId, entry] of Object.entries(next)) {
    const before = previous[taskId]?.phase;
    if (before !== "thinking" || !DECIDED_PHASES.includes(entry.phase)) continue;
    const agentId = entry.decision?.agentId ?? entry.agentId;
    if (agentId === undefined) continue;
    events.push({ type: "decided", agentId });
    decided = true;
  }
  if (isThinking(next)) {
    if (!isThinking(previous) || decided) events.push({ type: "thinking-started" });
  } else if (isThinking(previous) && !decided) {
    events.push({ type: "thinking-stopped" });
  }
  return events;
}

/** État de départ au montage : en réflexion si une décision est déjà en cours, au repos sinon. */
export function initialCeoStage(requests: CeoRequestsSnapshot): CeoStage {
  return isThinking(requests) ? { mode: "thinking" } : IDLE_CEO_STAGE;
}
