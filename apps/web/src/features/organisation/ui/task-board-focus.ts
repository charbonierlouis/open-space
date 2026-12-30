import type { Id, TaskStatus } from "@open-space/shared/domain";
import type { boardLayout } from "./task-board-view";

/**
 * Focus en attente vers une carte : pendant une action (Retirer l'agent, Relancer, Redemander…), le
 * bouton désactivé perd le focus, puis la carte change de colonne. On garde donc l'intention (« la
 * carte X ») et on la consomme au rendu où la carte est à sa place.
 */
export interface PendingFocus {
  readonly cardId: Id;
  /** Onglet à afficher d'abord (mode onglets), `null` pour rester sur l'onglet courant. */
  readonly tab: TaskStatus | null;
  /** Colonne où la carte doit se trouver avant de recevoir le focus, `null` : là où elle est. */
  readonly expected: TaskStatus | null;
}

/**
 * Choix : en mode onglets, on **suit la carte** en basculant sur l'onglet de destination (c'est ce
 * qui se passe à l'écran en mode colonnes, où la carte change de colonne sous le regard), plutôt
 * que de laisser le focus sur un onglet qui n'a plus la carte. Le déplacement est aussi annoncé
 * dans la région `status` du tableau. `destination` est `null` quand l'action a échoué : la carte
 * n'a pas bougé, on lui rend le focus sans changer d'onglet.
 */
export function planCardFocus(input: {
  cardId: Id;
  layout: ReturnType<typeof boardLayout>;
  currentTab: TaskStatus;
  destination: TaskStatus | null;
}): PendingFocus {
  const { cardId, layout, currentTab, destination } = input;
  const switchTab = layout === "tabs" && destination !== null && destination !== currentTab;
  return { cardId, tab: switchTab ? destination : null, expected: destination };
}

/**
 * « Voir la tâche » depuis une autre fenêtre (discussion avec le CEO) : le focus va à la carte de la
 * tâche, avec la même règle que pour une action sur une carte (en onglets, on bascule sur son onglet).
 * `null` si la tâche n'est pas (ou pas encore) connue.
 */
export function planTaskFocus(input: {
  taskId: Id;
  tasks: readonly { readonly id: Id; readonly status: TaskStatus }[];
  layout: ReturnType<typeof boardLayout>;
  currentTab: TaskStatus;
}): PendingFocus | null {
  const task = input.tasks.find((candidate) => candidate.id === input.taskId);
  if (!task) return null;
  return planCardFocus({
    cardId: task.id,
    layout: input.layout,
    currentTab: input.currentTab,
    destination: task.status,
  });
}

/** `focus` : la carte est prête ; `wait` : pas encore dans la colonne attendue ; `drop` : disparue. */
export function readyToFocus(
  pending: PendingFocus,
  cards: readonly { readonly id: Id; readonly status: TaskStatus }[],
): "focus" | "wait" | "drop" {
  const card = cards.find((candidate) => candidate.id === pending.cardId);
  if (!card) return "drop";
  return pending.expected === null || card.status === pending.expected ? "focus" : "wait";
}

/** Une demande « Voir la tâche » : chaque clic en crée une, même pour la tâche déjà visée. */
export interface FocusRequest {
  readonly taskId: Id;
}

export function focusRequest(taskId: Id): FocusRequest {
  return { taskId };
}

/** La demande n'a pas encore reçu son focus (identité de l'objet : un second clic est une nouvelle demande). */
export function isNewFocusRequest(promised: FocusRequest | null, request: FocusRequest): boolean {
  return promised !== request;
}

/**
 * La carte qui avait le focus a disparu (#449, archivage) : sa voisine dans la colonne, la suivante ou
 * à défaut la précédente, parmi celles qui restent. `null` : la colonne est vidée.
 */
export function neighborCard(
  column: readonly Id[],
  removedId: Id,
  remaining: readonly Id[],
): Id | null {
  const index = column.indexOf(removedId);
  const around = [...column.slice(index + 1), ...column.slice(0, index).reverse()];
  return around.find((id) => remaining.includes(id)) ?? null;
}
