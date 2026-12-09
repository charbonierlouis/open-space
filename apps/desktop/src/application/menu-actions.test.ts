import { describe, expect, it } from "vitest";
import { statusOf } from "../domain/shell-state";
import {
  DEFAULT_SHELL_SETTINGS,
  withLaunchAtLogin,
  withWorkspaceRoot,
} from "../domain/shell-settings";
import {
  FakeBridgeProcess,
  FakeClaudeLogin,
  FakeFolderPicker,
  FakeLogger,
  FakeLinkCodes,
  FakeLoginItems,
  FakeOpener,
  FakeQuitter,
  InMemorySettingsStore,
  ManualScheduler,
} from "../testing/fakes";
import { BridgeSupervisor } from "./bridge-supervisor";
import { MenuActions } from "./menu-actions";
import { OpenOpenSpace } from "./open-open-space";
import { QuitShell } from "./quit-shell";
import { ShellStore } from "./shell-store";

function setup(options: { pick?: string | null; loginSupported?: boolean } = {}) {
  const bridge = new FakeBridgeProcess();
  const store = new ShellStore();
  const logger = new FakeLogger();
  const scheduler = new ManualScheduler();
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
  const folderPicker = new FakeFolderPicker(options.pick ?? null);
  const loginItems = new FakeLoginItems(options.loginSupported ?? true);
  const claudeLogin = new FakeClaudeLogin();
  const pollScheduler = new ManualScheduler();
  const quitter = new FakeQuitter();
  const settings = new InMemorySettingsStore();
  const updates = { restarts: 0, restartToUpdate: async () => void (updates.restarts += 1) };
  const actions = new MenuActions({
    updates,
    store,
    supervisor,
    settings,
    opener,
    openOpenSpace: new OpenOpenSpace(
      opener,
      "http://localhost:3000",
      logger,
      new FakeLinkCodes(),
      new ManualScheduler(),
    ),
    folderPicker,
    loginItems,
    claudeLogin,
    quit: new QuitShell(supervisor, quitter, logger),
    documentsDir: "/home/ada/Documents",
    logger,
    scheduler: pollScheduler,
  });
  return {
    updates,
    scheduler: pollScheduler,
    bridge,
    store,
    opener,
    folderPicker,
    loginItems,
    claudeLogin,
    quitter,
    settings,
    actions,
    logger,
    supervisor,
  };
}

describe("MenuActions : ouvrir Open Space", () => {
  it("ouvre l'URL de l'app web dans le navigateur", async () => {
    const { actions, opener } = setup();
    await actions.handle("open");
    expect(opener.opened).toEqual(["http://localhost:3000"]);
  });

  it("refuse d'ouvrir une URL qui n'est pas http(s)", async () => {
    const opener = new FakeOpener();
    const logger = new FakeLogger();
    await new OpenOpenSpace(
      opener,
      "file:///etc/passwd",
      logger,
      new FakeLinkCodes(),
      new ManualScheduler(),
    ).execute();
    expect(opener.opened).toEqual([]);
    expect(logger.errors.join()).toContain("file:///etc/passwd");
  });
});

describe("MenuActions : racine des espaces de travail", () => {
  it("enregistre le dossier choisi et redémarre le bridge avec cette racine", async () => {
    const { actions, bridge, settings, store, folderPicker } = setup({ pick: "/work/os" });
    await actions.handle("chooseWorkspaceRoot");
    expect(folderPicker.asked).toEqual(["/home/ada/Documents"]);
    expect(settings.saved.at(-1)?.workspaceRoot).toBe("/work/os");
    expect(store.getSettings().workspaceRoot).toBe("/work/os");
    expect(bridge.launches.map((l) => l.workspaceRoot)).toEqual(["/work/os"]);
  });

  it("ne change rien quand l'utilisateur annule", async () => {
    const { actions, bridge, settings } = setup({ pick: null });
    await actions.handle("chooseWorkspaceRoot");
    expect(settings.saved).toEqual([]);
    expect(bridge.launches).toEqual([]);
  });

  it("ne redémarre pas le bridge quand le dossier est déjà la racine effective", async () => {
    const { actions, bridge, settings } = setup({ pick: "/home/ada/Documents" });
    await actions.handle("chooseWorkspaceRoot");
    expect(settings.saved).toEqual([]);
    expect(bridge.launches).toEqual([]);
  });

  it("propose comme point de départ la racine déjà choisie", async () => {
    const { actions, store, folderPicker } = setup({ pick: null });
    store.setSettings(withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"));
    await actions.handle("chooseWorkspaceRoot");
    expect(folderPicker.asked).toEqual(["/work/os"]);
  });
});

describe("MenuActions : échec de l'enregistrement des réglages", () => {
  it("garde l'ancienne racine et ne redémarre pas le bridge", async () => {
    const { actions, settings, store, bridge } = setup({ pick: "/work/os" });
    settings.saveFailure = new Error("disque plein");
    await expect(actions.handle("chooseWorkspaceRoot")).rejects.toThrow("disque plein");
    expect(store.getSettings().workspaceRoot).toBeNull();
    expect(bridge.launches).toEqual([]);
  });

  it("garde le démarrage à l'ouverture de session inchangé, y compris côté système", async () => {
    const { actions, settings, store, loginItems } = setup();
    settings.saveFailure = new Error("disque plein");
    await expect(actions.handle("toggleLaunchAtLogin")).rejects.toThrow("disque plein");
    expect(store.getSettings().launchAtLogin).toBe(false);
    expect(loginItems.enabled).toBeNull();
  });
});

describe("MenuActions : démarrer à l'ouverture de session", () => {
  it("bascule le réglage, l'enregistre et le transmet au système", async () => {
    const { actions, loginItems, settings, store } = setup();
    await actions.handle("toggleLaunchAtLogin");
    expect(loginItems.enabled).toBe(true);
    expect(store.getSettings().launchAtLogin).toBe(true);
    expect(settings.saved.at(-1)?.launchAtLogin).toBe(true);
    await actions.handle("toggleLaunchAtLogin");
    expect(loginItems.enabled).toBe(false);
    expect(store.getSettings().launchAtLogin).toBe(false);
  });

  it("ne fait rien là où le système ne le gère pas", async () => {
    const { actions, loginItems, settings } = setup({ loginSupported: false });
    await actions.handle("toggleLaunchAtLogin");
    expect(loginItems.enabled).toBeNull();
    expect(settings.saved).toEqual([]);
  });

  it("repart du réglage courant", async () => {
    const { actions, store, loginItems } = setup();
    store.setSettings(withLaunchAtLogin(DEFAULT_SHELL_SETTINGS, true));
    await actions.handle("toggleLaunchAtLogin");
    expect(loginItems.enabled).toBe(false);
  });
});

describe("MenuActions : journaux, reconnexion, redémarrage, quitter", () => {
  it("affiche les journaux", async () => {
    const { actions, opener } = setup();
    await actions.handle("showLogs");
    expect(opener.logsShown).toBe(1);
  });

  it("« Se reconnecter à Claude » lance le login ; l'avertissement tombe au contrôle réussi (#157)", async () => {
    const { actions, claudeLogin, store, bridge } = setup();
    bridge.emit({ type: "claude-session-expired" });
    expect(statusOf(store.getState())).toEqual({ kind: "claude-session-expired" });
    await actions.handle("reconnectClaude");
    expect(claudeLogin.starts).toBe(1);
    expect(statusOf(store.getState())).toEqual({ kind: "claude-session-expired" });
    bridge.emit({ type: "claude-sign-in", status: "subscription" });
    expect(statusOf(store.getState())).toEqual({ kind: "waiting" });
  });

  it("après le clic, contrôle toutes les 10 s pendant 5 min, arrêté dès la reconnexion (#157)", async () => {
    const { actions, bridge, supervisor, scheduler } = setup();
    supervisor.start();
    bridge.emit({ type: "claude-sign-in", status: "signed_out" });
    await actions.handle("reconnectClaude");
    expect(scheduler.pendingDelays).toEqual([10_000]);
    scheduler.fireAll();
    expect(bridge.signInChecks).toBe(1);
    expect(scheduler.pendingDelays).toEqual([10_000]);
    bridge.emit({ type: "claude-sign-in", status: "subscription" });
    scheduler.fireAll();
    expect(bridge.signInChecks).toBe(1);
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("abandonne les contrôles rapprochés au bout de 5 min (#157)", async () => {
    const { actions, bridge, supervisor, scheduler } = setup();
    supervisor.start();
    bridge.emit({ type: "claude-sign-in", status: "signed_out" });
    await actions.handle("reconnectClaude");
    for (let i = 0; i < 40; i += 1) scheduler.fireAll();
    expect(bridge.signInChecks).toBe(30);
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("garde l'avertissement et consigne l'erreur si le login ne peut pas démarrer", async () => {
    const { actions, claudeLogin, store, bridge, logger } = setup();
    claudeLogin.failure = new Error("pas de terminal");
    bridge.emit({ type: "claude-session-expired" });
    await actions.handle("reconnectClaude");
    expect(statusOf(store.getState())).toEqual({ kind: "claude-session-expired" });
    expect(logger.errors.join()).toContain("pas de terminal");
  });

  it("« Redémarrer le bridge » relance l'hôte", async () => {
    const { actions, bridge, supervisor } = setup();
    supervisor.start();
    bridge.emit({ type: "failed", message: "boum" });
    bridge.exit(1);
    await actions.handle("restartBridge");
    expect(bridge.launches).toHaveLength(2);
  });

  it("« Quitter » arrête proprement le bridge puis termine l'application", async () => {
    const { actions, bridge, quitter, supervisor } = setup();
    supervisor.start();
    await actions.handle("quit");
    expect(bridge.stopRequests).toBe(1);
    expect(quitter.exits).toBe(1);
  });
});

describe("QuitShell", () => {
  it("n'arrête qu'une fois même si on quitte deux fois", async () => {
    const bridge = new FakeBridgeProcess();
    const store = new ShellStore();
    const logger = new FakeLogger();
    const supervisor = new BridgeSupervisor({
      bridge,
      store,
      scheduler: new ManualScheduler(),
      logger,
      webUrl: "http://localhost:3000",
      documentsDir: "/d",
      stopTimeoutMs: 1,
    });
    const quitter = new FakeQuitter();
    const quit = new QuitShell(supervisor, quitter, logger);
    supervisor.start();
    await Promise.all([quit.execute(), quit.execute()]);
    expect(bridge.stopRequests).toBe(1);
    expect(quitter.exits).toBe(1);
  });

  it("quitte même si l'arrêt propre échoue", async () => {
    const quitter = new FakeQuitter();
    const logger = new FakeLogger();
    const failing = {
      stop: async () => Promise.reject(new Error("boum")),
    } as unknown as BridgeSupervisor;
    await new QuitShell(failing, quitter, logger).execute();
    expect(quitter.exits).toBe(1);
    expect(logger.errors.join()).toContain("boum");
  });
});

describe("MenuActions : mise à jour (#81)", () => {
  it("« Une mise à jour est prête — redémarrer » demande le redémarrage pour mise à jour", async () => {
    const { actions, updates } = setup();
    await actions.handle("installUpdate");
    expect(updates.restarts).toBe(1);
  });
});
