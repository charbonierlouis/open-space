import { describe, expect, it } from "vitest";
import { statusOf } from "../domain/shell-state";
import {
  FakeBridgeProcess,
  FakeLogger,
  FakeLoginItems,
  FakeOpener,
  FakeQuitter,
  FakeSingleInstance,
  FakeTrayView,
  InMemorySettingsStore,
  ManualScheduler,
} from "../testing/fakes";
import { BridgeSupervisor } from "./bridge-supervisor";
import { DesktopLifecycle } from "./desktop-lifecycle";
import { OpenOpenSpace } from "./open-open-space";
import { ShellStore } from "./shell-store";
import { withWorkspaceRoot, DEFAULT_SHELL_SETTINGS } from "../domain/shell-settings";

function setup(
  options: { lock?: boolean; loginSupported?: boolean; loginEnabledBySystem?: boolean } = {},
) {
  const bridge = new FakeBridgeProcess();
  const store = new ShellStore();
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const supervisor = new BridgeSupervisor({
    bridge,
    store,
    scheduler,
    logger,
    webUrl: "http://localhost:3000",
    documentsDir: "/home/ada/Documents",
    stopTimeoutMs: 8000,
  });
  const opener = new FakeOpener();
  const tray = new FakeTrayView();
  const quitter = new FakeQuitter();
  const singleInstance = new FakeSingleInstance(options.lock ?? true);
  const settings = new InMemorySettingsStore(withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"));
  const lifecycle = new DesktopLifecycle({
    singleInstance,
    settings,
    store,
    supervisor,
    tray,
    quitter,
    openOpenSpace: new OpenOpenSpace(opener, "http://localhost:3000", logger),
    loginItems: new FakeLoginItems(
      options.loginSupported ?? true,
      options.loginEnabledBySystem ?? false,
    ),
    documentsDir: "/home/ada/Documents",
    logger,
  });
  return { bridge, store, tray, quitter, singleInstance, opener, lifecycle, settings, logger };
}

describe("DesktopLifecycle : démarrage", () => {
  it("charge les réglages, affiche l'icône et lance le bridge", async () => {
    const { bridge, tray, lifecycle, store } = setup();
    expect(await lifecycle.start()).toBe("started");
    expect(store.getSettings().workspaceRoot).toBe("/work/os");
    expect(bridge.launches).toHaveLength(1);
    expect(tray.renders.length).toBeGreaterThan(0);
    expect(tray.last[0]).toEqual({ kind: "label", text: "En attente d'Open Space" });
  });

  it("met à jour le menu à chaque changement d'état (relié, code d'appairage)", async () => {
    const { bridge, tray, lifecycle } = setup();
    await lifecycle.start();
    bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });
    bridge.emit({ type: "pairing-code", code: "ABC123", expiresAt: 5 });
    bridge.emit({ type: "linked-pages", count: 1 });
    const texts = tray.last.map((entry) => ("text" in entry ? entry.text : ""));
    expect(texts).toContain("Relié à Open Space");
    expect(texts).toContain("Code d'appairage : ABC-123");
  });

  it("masque la case de démarrage à l'ouverture de session là où elle n'est pas gérée", async () => {
    const { tray, lifecycle } = setup({ loginSupported: false });
    await lifecycle.start();
    expect(tray.last.some((e) => e.kind === "checkbox")).toBe(false);
  });

  it("garde l'icône même si le bridge ne démarre pas (erreur visible dans le menu)", async () => {
    const { bridge, tray, lifecycle, store } = setup();
    bridge.launchError = new Error("boum");
    await lifecycle.start();
    expect(statusOf(store.getState())).toEqual({ kind: "error", message: "boum" });
    expect(tray.last[0]).toEqual({ kind: "label", text: "Erreur : boum" });
  });
});

describe("DesktopLifecycle : démarrage à l'ouverture de session", () => {
  it("resynchronise la case avec l'état réel du système (modifié hors de l'app)", async () => {
    const { lifecycle, store, tray } = setup({ loginEnabledBySystem: true });
    await lifecycle.start();
    expect(store.getSettings().launchAtLogin).toBe(true);
    expect(tray.last.find((e) => e.kind === "checkbox")).toMatchObject({ checked: true });
  });

  it("ne consulte pas le système là où ce n'est pas géré", async () => {
    const { lifecycle, store } = setup({ loginSupported: false, loginEnabledBySystem: true });
    await lifecycle.start();
    expect(store.getSettings().launchAtLogin).toBe(false);
  });
});

describe("DesktopLifecycle : instance unique", () => {
  it("une seconde instance se ferme sans lancer de bridge ni d'icône", async () => {
    const { bridge, tray, quitter, lifecycle } = setup({ lock: false });
    expect(await lifecycle.start()).toBe("already-running");
    expect(quitter.exits).toBe(1);
    expect(bridge.launches).toHaveLength(0);
    expect(tray.renders).toHaveLength(0);
  });

  it("une deuxième ouverture réaffiche la première (ouvre Open Space)", async () => {
    const { singleInstance, opener, lifecycle, bridge } = setup();
    await lifecycle.start();
    singleInstance.launchSecond();
    expect(opener.opened).toEqual(["http://localhost:3000"]);
    expect(bridge.launches).toHaveLength(1);
  });
});
