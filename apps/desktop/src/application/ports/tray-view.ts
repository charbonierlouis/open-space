import type { TrayMenuEntry } from "../../domain/tray-menu";

/** Icône de la barre de menus (macOS) ou de la zone de notification (Windows). */
export interface TrayView {
  /** Remplace le menu de l'icône. */
  render(menu: readonly TrayMenuEntry[]): void;
}
