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

describe("toMenuTemplate : sous-menu (#81)", () => {
  it("traduit un sous-menu et ses entrées, clics compris", () => {
    const onAction = vi.fn();
    const template = toMenuTemplate(
      [
        {
          kind: "submenu",
          text: "À propos d'Open Space",
          entries: [
            { kind: "label", text: "Open Space 1.4.0" },
            { kind: "action", id: "showLogs", text: "Journaux" },
          ],
        },
      ],
      onAction,
    );
    expect(template).toMatchObject([
      {
        label: "À propos d'Open Space",
        submenu: [{ label: "Open Space 1.4.0", enabled: false }, { label: "Journaux" }],
      },
    ]);
    const submenu = template[0]?.submenu as Array<{ click?: (...args: never[]) => void }>;
    submenu[1]?.click?.();
    expect(onAction.mock.calls).toEqual([["showLogs"]]);
  });
});
