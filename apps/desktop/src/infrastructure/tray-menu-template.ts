import type { MenuItemConstructorOptions } from "electron";
import type { TrayMenuActionId, TrayMenuEntry } from "../domain/tray-menu";

/** Traduit le modèle de menu du domaine en modèle de menu Electron. */
export function toMenuTemplate(
  entries: readonly TrayMenuEntry[],
  onAction: (id: TrayMenuActionId) => void,
): MenuItemConstructorOptions[] {
  return entries.map((entry): MenuItemConstructorOptions => {
    switch (entry.kind) {
      case "separator":
        return { type: "separator" };
      case "label":
        return { label: entry.text, enabled: false };
      case "action":
        return {
          label: entry.text,
          ...(entry.detail === undefined ? {} : { sublabel: entry.detail }),
          click: () => onAction(entry.id),
        };
      case "submenu":
        return { label: entry.text, submenu: toMenuTemplate(entry.entries, onAction) };
      case "checkbox":
        return {
          label: entry.text,
          type: "checkbox",
          checked: entry.checked,
          click: () => onAction(entry.id),
        };
    }
  });
}
