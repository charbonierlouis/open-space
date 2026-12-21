import type { AgentActivity } from "@open-space/shared/domain";
import { doneBubbleExpiry, type LiveBoard } from "@/features/agent-sessions/domain/live-activity";
import type { PermissionRequest } from "@/features/agent-sessions/domain/session-events";
import type { AgentLiveState } from "@/features/office-scene/domain/agent-bubble";

/** Activités dont la scène affiche la phrase (un chemin de fichier) ; pour les autres, jamais de texte libre. */
const SHOWS_DETAIL: ReadonlySet<AgentActivity> = new Set(["reading", "editing"]);

/**
 * L'activité en direct (#56), réduite à ce que la scène affiche. Le dernier message, la tâche et
 * l'horodatage changent à chaque message de l'agent sans rien changer à la scène : ils ne l'atteignent
 * pas. Le détail n'est transmis que pour la lecture et l'édition : la commande d'un terminal ne quitte
 * jamais la composition (et une nouvelle commande ne redessine rien).
 *
 * La main levée (« attend votre accord ») vient des demandes d'accord en attente et non expirées à
 * l'instant `now`, pas du seul statut : un statut resté « attend » après la réponse ou l'expiration compte
 * pour de la réflexion. La pastille « Terminé » s'éteint 30 s après sa réception (#230) : l'agent
 * retombe au repos ; le tableau, lui, n'est pas modifié. Vit dans `src/app` : la composition est seule à connaître les deux contextes.
 */
export function toSceneActivities(
  board: LiveBoard,
  permissions: readonly PermissionRequest[] = [],
  now = 0,
): Record<string, AgentLiveState> {
  const waiting = new Set(
    permissions.filter((request) => request.expiresAt > now).map((request) => request.agentId),
  );
  const scene: Record<string, AgentLiveState> = Object.fromEntries(
    Object.values(board)
      .filter((live) => (doneBubbleExpiry(live) ?? Infinity) > now)
      .map((live): [string, AgentLiveState] => {
        if (waiting.has(live.agentId)) return [live.agentId, { activity: "waiting_permission" }];
        const activity = live.activity === "waiting_permission" ? "thinking" : live.activity;
        return [
          live.agentId,
          {
            activity,
            ...(live.detail !== undefined && SHOWS_DETAIL.has(activity)
              ? { detail: live.detail }
              : {}),
          },
        ];
      }),
  );
  for (const agentId of waiting) scene[agentId] = { activity: "waiting_permission" };
  return scene;
}

/** Prochain instant (ms) où une demande encore valable expire ; `null` sans demande valable. */
export function nextPermissionExpiry(
  permissions: readonly PermissionRequest[],
  now: number,
): number | null {
  const upcoming = permissions.map((request) => request.expiresAt).filter((at) => at > now);
  return upcoming.length === 0 ? null : Math.min(...upcoming);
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
