import type { LiveBoard } from "@/features/agent-sessions/domain/live-activity";
import type { AgentLiveState } from "@/features/office-scene/domain/agent-bubble";

/**
 * L'activité en direct (#56), réduite à ce que la scène affiche : l'activité et sa phrase. Le dernier
 * message, la tâche et l'horodatage changent à chaque message de l'agent sans rien changer à la
 * scène : ils ne l'atteignent pas. Vit dans `src/app` : la composition est seule à connaître les deux
 * contextes.
 */
export function toSceneActivities(board: LiveBoard): Record<string, AgentLiveState> {
  return Object.fromEntries(
    Object.values(board).map((live) => [
      live.agentId,
      {
        activity: live.activity,
        ...(live.detail !== undefined ? { detail: live.detail } : {}),
      },
    ]),
  );
}

/** Mêmes activités et mêmes phrases pour les mêmes agents : la scène n'a pas à se redessiner. */
export function sameSceneActivities(
  a: Readonly<Record<string, AgentLiveState>>,
  b: Readonly<Record<string, AgentLiveState>>,
): boolean {
  const ids = Object.keys(a);
  if (ids.length !== Object.keys(b).length) return false;
  return ids.every((id) => {
    const other = b[id];
    return (
      other !== undefined && other.activity === a[id]!.activity && other.detail === a[id]!.detail
    );
  });
}
