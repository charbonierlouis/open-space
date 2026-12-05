import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHELL_SETTINGS,
  effectiveWorkspaceRoot,
  parseShellSettings,
  withLaunchAtLogin,
  withWelcomeShown,
  withWorkspaceRoot,
} from "./shell-settings";

describe("réglages de la coque", () => {
  it("par défaut : racine du dossier Documents, pas de démarrage à l'ouverture de session", () => {
    expect(DEFAULT_SHELL_SETTINGS).toEqual({
      workspaceRoot: null,
      launchAtLogin: false,
      welcomeShown: false,
    });
    expect(effectiveWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/home/ada/Documents")).toBe(
      "/home/ada/Documents",
    );
  });

  it("une racine choisie l'emporte sur Documents", () => {
    const settings = withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os");
    expect(effectiveWorkspaceRoot(settings, "/home/ada/Documents")).toBe("/work/os");
  });

  it("change le démarrage à l'ouverture de session sans toucher au reste", () => {
    const settings = withLaunchAtLogin(withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"), true);
    expect(settings).toEqual({
      workspaceRoot: "/work/os",
      launchAtLogin: true,
      welcomeShown: false,
    });
  });

  it("relit des réglages valides", () => {
    expect(parseShellSettings({ workspaceRoot: "/work/os", launchAtLogin: true })).toEqual({
      workspaceRoot: "/work/os",
      launchAtLogin: true,
      welcomeShown: false,
    });
    expect(
      parseShellSettings({ workspaceRoot: "C:\\Users\\ada\\OS", launchAtLogin: false }),
    ).toEqual({ workspaceRoot: "C:\\Users\\ada\\OS", launchAtLogin: false, welcomeShown: false });
  });

  it.each([
    ["rien", undefined],
    ["null", null],
    ["un tableau", []],
    ["du texte", "x"],
  ])("retombe sur les valeurs par défaut pour %s", (_name, raw) => {
    expect(parseShellSettings(raw)).toEqual(DEFAULT_SHELL_SETTINGS);
  });

  it("ignore champ par champ ce qui est invalide (racine relative, vide ou non textuelle)", () => {
    expect(parseShellSettings({ workspaceRoot: "relatif/dossier", launchAtLogin: true })).toEqual({
      workspaceRoot: null,
      launchAtLogin: true,
      welcomeShown: false,
    });
    expect(parseShellSettings({ workspaceRoot: "", launchAtLogin: "oui" })).toEqual(
      DEFAULT_SHELL_SETTINGS,
    );
    expect(parseShellSettings({ workspaceRoot: 42 })).toEqual(DEFAULT_SHELL_SETTINGS);
  });

  it("l'accueil du premier lancement n'est pas montré par défaut, puis enregistré comme montré", () => {
    expect(DEFAULT_SHELL_SETTINGS.welcomeShown).toBe(false);
    const settings = withWelcomeShown(withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"));
    expect(settings).toEqual({
      workspaceRoot: "/work/os",
      launchAtLogin: false,
      welcomeShown: true,
    });
  });

  it("relit welcomeShown de façon sûre : seul `true` compte", () => {
    expect(parseShellSettings({ welcomeShown: true }).welcomeShown).toBe(true);
    for (const raw of [false, "true", 1, null, {}]) {
      expect(parseShellSettings({ welcomeShown: raw }).welcomeShown).toBe(false);
    }
  });
});
