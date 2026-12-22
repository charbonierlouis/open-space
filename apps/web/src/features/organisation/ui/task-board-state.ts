import type { Id } from "@open-space/shared/domain";
import type { TaskChangeFailure } from "../application/task-commands-from-browser";
import type { TaskView } from "../domain/task";

/** Point d'ancrage d'un panneau flottant (coordonnées de la fenêtre du navigateur, en px). */
export interface Anchor {
  readonly left: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Ce qui est ouvert au-dessus du tableau : une seule chose à la fois (création, modification,
 * résultat, confirmation, choix de l'agent, menu d'une carte). État d'UI pur.
 */
export type Overlay =
  | { readonly kind: "none" }
  | { readonly kind: "create"; readonly officeId: Id }
  | { readonly kind: "edit"; readonly taskId: Id }
  | { readonly kind: "result"; readonly taskId: Id }
  | { readonly kind: "confirm"; readonly what: "delete" | "reset"; readonly taskId: Id }
  | {
      readonly kind: "assign";
      readonly taskId: Id;
      /** Le bouton « Confier à… » (clavier compris) ou le dépôt d'une carte sur « À faire ». */
      readonly from: "button" | "drop";
      readonly anchor: Anchor;
    }
  | { readonly kind: "menu"; readonly taskId: Id; readonly anchor: Anchor }
  /** « Le CEO » : réflexion, proposition, embauche suggérée ou repli en cas d'échec (#88). */
  | { readonly kind: "ceo"; readonly taskId: Id }
  /** « Confier à un workflow… » : choix du workflow, récapitulatif, confirmation (#75). */
  | { readonly kind: "workflow-launch"; readonly taskId: Id }
  /** Suivi d'un workflow : historique des étapes et actions (#75). */
  | { readonly kind: "workflow-run"; readonly taskId: Id };

export const initialOverlay: Overlay = { kind: "none" };

export type OverlayAction =
  | { type: "create"; officeId: Id }
  | { type: "edit"; taskId: Id }
  | { type: "result"; taskId: Id }
  | { type: "confirm"; what: "delete" | "reset"; taskId: Id }
  | { type: "assign"; taskId: Id; from: "button" | "drop"; anchor: Anchor }
  | { type: "menu"; taskId: Id; anchor: Anchor }
  | { type: "ceo"; taskId: Id }
  | { type: "workflow-launch"; taskId: Id }
  | { type: "workflow-run"; taskId: Id }
  | { type: "close" };

export function overlayReducer(_current: Overlay, action: OverlayAction): Overlay {
  if (action.type === "close") return initialOverlay;
  const { type, ...rest } = action;
  return { kind: type, ...rest } as Overlay;
}

const find = (tasks: readonly TaskView[], id: Id) => tasks.find((task) => task.id === id);

/**
 * La tâche visée peut changer pendant que la fenêtre est ouverte (l'agent a fini, un autre onglet l'a
 * supprimée) : la fenêtre se ferme quand son action n'a plus de sens, sinon elle reste telle quelle.
 */
export function reconcileOverlay(overlay: Overlay, tasks: readonly TaskView[]): Overlay {
  switch (overlay.kind) {
    case "none":
    case "create":
      return overlay;
    case "result":
      return find(tasks, overlay.taskId)?.status === "review" ? overlay : initialOverlay;
    case "assign":
    case "workflow-launch":
    case "edit": {
      const status = find(tasks, overlay.taskId)?.status;
      return status === "backlog" || status === "todo" ? overlay : initialOverlay;
    }
    case "confirm": {
      const task = find(tasks, overlay.taskId);
      if (!task) return initialOverlay;
      return overlay.what === "reset" && task.status !== "in_progress" ? initialOverlay : overlay;
    }
    case "workflow-run": {
      const status = find(tasks, overlay.taskId)?.status;
      return status === "in_progress" || status === "review" ? overlay : initialOverlay;
    }
    case "menu":
    case "ceo":
      return find(tasks, overlay.taskId) ? overlay : initialOverlay;
  }
}

/** Le message affiché pour un échec : celui de l'API tel quel, ou une phrase simple pour une panne. */
export function describeTaskFailure(failure: TaskChangeFailure): string {
  switch (failure.kind) {
    case "invalid":
    case "rejected":
      return failure.message;
    case "unavailable":
      return "Le serveur ne répond pas. Réessayez dans un instant.";
    case "not_ready":
      return "Les tâches se chargent encore, réessayez dans un instant.";
  }
}

/**
 * Annonce après la relecture. Une tâche redemandée dont l'agent n'est plus dans le bureau retourne
 * dans le Backlog (`reworkTask`) : on le dit au lieu d'annoncer une relance qui n'a pas lieu.
 */
export function reviewOutcomeMessage(
  action: "approve" | "rework",
  task: Pick<TaskView, "title" | "status">,
  agentName: string,
): string {
  if (action === "approve") return `« ${task.title} » est validée.`;
  return task.status === "backlog"
    ? `« ${task.title} » est retournée dans la boîte à idées (son agent a changé de bureau).`
    : `« ${task.title} » est redemandée à ${agentName}.`;
}
