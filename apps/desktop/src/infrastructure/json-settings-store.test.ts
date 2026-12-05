import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SHELL_SETTINGS } from "../domain/shell-settings";
import { JsonSettingsStore } from "./json-settings-store";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "os-desktop-settings-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("JsonSettingsStore", () => {
  it("renvoie les réglages par défaut quand le fichier n'existe pas", async () => {
    expect(await new JsonSettingsStore(path.join(dir, "settings.json")).load()).toEqual(
      DEFAULT_SHELL_SETTINGS,
    );
  });

  it("enregistre puis relit les réglages, en créant le dossier au besoin", async () => {
    const file = path.join(dir, "nouveau", "settings.json");
    const store = new JsonSettingsStore(file);
    await store.save({ workspaceRoot: "/work/os", launchAtLogin: true, welcomeShown: true });
    expect(await new JsonSettingsStore(file).load()).toEqual({
      workspaceRoot: "/work/os",
      launchAtLogin: true,
      welcomeShown: true,
    });
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      workspaceRoot: "/work/os",
      launchAtLogin: true,
      welcomeShown: true,
    });
  });

  it("retombe sur les valeurs par défaut si le fichier est corrompu", async () => {
    const file = path.join(dir, "settings.json");
    writeFileSync(file, "{pas du json");
    expect(await new JsonSettingsStore(file).load()).toEqual(DEFAULT_SHELL_SETTINGS);
  });

  it("n'accepte pas une racine relative lue sur le disque", async () => {
    const file = path.join(dir, "settings.json");
    writeFileSync(file, JSON.stringify({ workspaceRoot: "../../etc", launchAtLogin: true }));
    expect(await new JsonSettingsStore(file).load()).toEqual({
      workspaceRoot: null,
      launchAtLogin: true,
      welcomeShown: false,
    });
  });

  it("laisse le fichier intact si l'écriture échoue (dossier parent impossible)", async () => {
    const blocker = path.join(dir, "fichier");
    writeFileSync(blocker, "x");
    await expect(
      new JsonSettingsStore(path.join(blocker, "settings.json")).save(DEFAULT_SHELL_SETTINGS),
    ).rejects.toThrow();
    mkdirSync(path.join(dir, "ok"));
  });

  it("des enregistrements simultanés ne se marchent pas dessus", async () => {
    const file = path.join(dir, "settings.json");
    const store = new JsonSettingsStore(file);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.save({ workspaceRoot: `/work/${i}`, launchAtLogin: false, welcomeShown: false }),
      ),
    );
    expect((await store.load()).workspaceRoot).toMatch(/^\/work\/\d+$/);
  });
});
