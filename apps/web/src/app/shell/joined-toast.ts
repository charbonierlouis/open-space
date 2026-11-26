/**
 * Bulle « X a rejoint l'équipe » : état d'UI pur, sans React ni minuterie. La bulle est consommée une
 * seule fois : une autre fenêtre qui s'ouvre ou la fin du délai l'efface, pour qu'elle ne réapparaisse
 * pas (et ne soit pas réannoncée) à la fermeture d'une fenêtre ouverte plus tard.
 */
export interface JoinedToast {
  readonly id: string;
  readonly message: string;
}

export type JoinedToastEvent =
  | { readonly type: "hired"; readonly toast: JoinedToast }
  | { readonly type: "panel-opened" }
  | { readonly type: "expired" };

export function toastAfterPanelChange(
  _current: JoinedToast | null,
  event: JoinedToastEvent,
): JoinedToast | null {
  switch (event.type) {
    case "hired":
      return event.toast;
    case "panel-opened":
    case "expired":
      return null;
  }
}
