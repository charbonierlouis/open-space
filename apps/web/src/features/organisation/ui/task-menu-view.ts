import type { CardActions } from "./task-board-view";

export type MenuKey = "edit" | "remove" | "reset";

export interface MenuItem {
  readonly key: MenuKey;
  readonly label: string;
  /** Action destructive : mise en garde visuelle (la confirmation vient ensuite). */
  readonly danger: boolean;
}

/** Entrées du menu d'une carte (les actions principales — confier, résultat, relancer — sont des boutons). */
export function menuItems(actions: CardActions): MenuItem[] {
  const items: MenuItem[] = [];
  if (actions.edit) {
    items.push({ key: "edit", label: "Modifier le titre ou la description", danger: false });
  }
  if (actions.reset) items.push({ key: "reset", label: "Remettre à faire…", danger: false });
  if (actions.remove) items.push({ key: "remove", label: "Supprimer la tâche…", danger: true });
  return items;
}
