import { describe, expect, it, vi } from "vitest";
import type { TrayMenuEntry } from "../domain/tray-menu";
import { toMenuTemplate } from "./tray-menu-template";

const entries: TrayMenuEntry[] = [
  { kind: "label", text: "En attente d'Open Space" },
  { kind: "separator" },
  { kind: "action", id: "open", text: "Ouvrir Open Space" },
  { kind: "action", id: "chooseWorkspaceRoot", text: "Racine…", detail: "/work/os" },
  { kind: "checkbox", id: "toggleLaunchAtLogin", text: "Démarrer", checked: true },
];

describe("toMenuTemplate", () => {
  it("traduit chaque entrée du modèle de menu", () => {
    const template = toMenuTemplate(entries, () => {});
    expect(template).toMatchObject([
      { label: "En attente d'Open Space", enabled: false },
      { type: "separator" },
      { label: "Ouvrir Open Space" },
      { label: "Racine…", sublabel: "/work/os" },
      { label: "Démarrer", type: "checkbox", checked: true },
    ]);
  });

  it("déclenche l'action de l'entrée cliquée, et seulement elle", () => {
    const onAction = vi.fn();
    const template = toMenuTemplate(entries, onAction);
    template[2]?.click?.({} as never, undefined, {} as never);
    template[4]?.click?.({} as never, undefined, {} as never);
    expect(onAction.mock.calls).toEqual([["open"], ["toggleLaunchAtLogin"]]);
  });

  it("une ligne d'état n'a pas de clic", () => {
    expect(toMenuTemplate(entries, () => {})[0]?.click).toBeUndefined();
  });
});
