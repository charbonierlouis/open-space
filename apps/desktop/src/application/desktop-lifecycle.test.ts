import { describe, expect, it } from "vitest";
import { statusOf } from "../domain/shell-state";
import {
  FakeBridgeProcess,
  FakeLinkCodes,
  FakeLogger,
  FakeLoginItems,
  FakeNotifier,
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
  options: {
    lock?: boolean;
    loginSupported?: boolean;
    loginEnabledBySystem?: boolean;
    welcomeShown?: boolean;
    platform?: string;
  } = {},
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
  const settings = new InMemorySettingsStore({
    ...withWorkspaceRoot(DEFAULT_SHELL_SETTINGS, "/work/os"),
    welcomeShown: options.welcomeShown ?? true,
  });
  const linkCodes = new FakeLinkCodes({
    kind: "issued",
    code: "K7M4QX",
    expiresAt: 9,
    port: 4317,
  });
  const openOpenSpace = new OpenOpenSpace(
    opener,
    "http://localhost:3000",
    logger,
    linkCodes,
    new ManualScheduler(),
  );
  const notifier = new FakeNotifier();
  const updates = { started: 0, startPeriodicChecks: () => void (updates.started += 1) };
  const lifecycle = new DesktopLifecycle({
    updates,
    about: {
      appVersion: "1.4.0",
      bridgeVersion: "0.9.2",
      protocolVersion: 13,
      minProtocolVersion: 12,
    },
    singleInstance,
    settings,
    store,
    supervisor,
    tray,
    quitter,
    openOpenSpace,
    loginItems: new FakeLoginItems(
      options.loginSupported ?? true,
      options.loginEnabledBySystem ?? false,
    ),
    notifier,
    scheduler,
    platform: options.platform ?? "darwin",
    documentsDir: "/home/ada/Documents",
    logger,
  });
  return {
    updates,
    bridge,
    store,
    tray,
    quitter,
    singleInstance,
    opener,
    lifecycle,
    settings,
    logger,
    notifier,
    scheduler,
    linkCodes,
    openOpenSpace,
  };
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
    await settle();
    expect(opener.opened).toEqual(["http://localhost:3000/relier#code=K7M4QX&port=4317"]);
    expect(bridge.launches).toHaveLength(1);
  });
});

/** Laisse s'enchaîner les promesses en attente (les doubles ne font aucune vraie attente). */
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const listen = (bridge: FakeBridgeProcess) =>
  bridge.emit({ type: "listening", host: "127.0.0.1", port: 4317 });

describe("DesktopLifecycle : accueil du premier lancement (#80)", () => {
  it("attend que le bridge écoute, ouvre Open Space relié, notifie, puis enregistre welcomeShown", async () => {
    const { bridge, opener, notifier, settings, lifecycle, store } = setup({
      welcomeShown: false,
    });
    await lifecycle.start();
    await settle();
    expect(opener.opened).toEqual([]);
    expect(notifier.shown).toEqual([]);

    listen(bridge);
    await settle();
    expect(opener.opened).toEqual(["http://localhost:3000/relier#code=K7M4QX&port=4317"]);
    expect(notifier.shown).toEqual([
      {
        title: "Open Space tourne dans la barre de menus",
        body: "Cliquez sur l'icône pour rouvrir Open Space",
      },
    ]);
    expect(settings.saved.at(-1)?.welcomeShown).toBe(true);
    expect(store.getSettings().welcomeShown).toBe(true);
  });

  it("sous Windows : « … dans la zone de notification »", async () => {
    const { bridge, notifier, lifecycle } = setup({ welcomeShown: false, platform: "win32" });
    await lifecycle.start();
    listen(bridge);
    await settle();
    expect(notifier.shown[0]?.title).toBe("Open Space tourne dans la zone de notification");
  });

  it("l'ouverture précède la notification, et welcomeShown n'est enregistré qu'ensuite", async () => {
    const { bridge, opener, notifier, settings, lifecycle } = setup({ welcomeShown: false });
    const order: string[] = [];
    const open = opener.openExternal.bind(opener);
    opener.openExternal = async (url) => {
      order.push("open");
      return open(url);
    };
    const notify = notifier.notify.bind(notifier);
    notifier.notify = (title, body) => {
      order.push("notify");
      notify(title, body);
    };
    const save = settings.save.bind(settings);
    settings.save = async (value) => {
      order.push("save");
      return save(value);
    };
    await lifecycle.start();
    listen(bridge);
    await settle();
    expect(order).toEqual(["open", "notify", "save"]);
  });

  it("n'attend pas plus de 20 s : sans écoute, rien n'est montré (retenté au prochain lancement)", async () => {
    const { bridge, opener, notifier, settings, scheduler, lifecycle } = setup({
      welcomeShown: false,
    });
    await lifecycle.start();
    expect(scheduler.pendingDelays).toContain(20_000);
    scheduler.fireAll();
    await settle();
    listen(bridge);
    await settle();
    expect(opener.opened).toEqual([]);
    expect(notifier.shown).toEqual([]);
    expect(settings.saved).toEqual([]);
  });

  it("si le bridge échoue : pas d'accueil, welcomeShown reste faux", async () => {
    const { bridge, opener, notifier, settings, lifecycle } = setup({ welcomeShown: false });
    await lifecycle.start();
    bridge.emit({ type: "failed", message: "port occupé" });
    await settle();
    expect(opener.opened).toEqual([]);
    expect(notifier.shown).toEqual([]);
    expect(settings.saved).toEqual([]);
  });

  it("si le démarrage échoue d'emblée : pas d'accueil", async () => {
    const { bridge, notifier, settings, lifecycle } = setup({ welcomeShown: false });
    bridge.launchError = new Error("boum");
    await lifecycle.start();
    await settle();
    expect(notifier.shown).toEqual([]);
    expect(settings.saved).toEqual([]);
  });

  it("déjà montré : les lancements suivants restent silencieux", async () => {
    const { bridge, opener, notifier, settings, scheduler, lifecycle } = setup({
      welcomeShown: true,
    });
    await lifecycle.start();
    listen(bridge);
    await settle();
    expect(opener.opened).toEqual([]);
    expect(notifier.shown).toEqual([]);
    expect(settings.saved).toEqual([]);
    expect(scheduler.pendingDelays).not.toContain(20_000);
  });

  it("un clic pendant l'attente de l'écoute : une seule ouverture, puis notification et welcomeShown", async () => {
    const { bridge, opener, notifier, settings, openOpenSpace, lifecycle } = setup({
      welcomeShown: false,
    });
    await lifecycle.start();
    listen(bridge);
    await openOpenSpace.execute();
    await settle();
    expect(opener.opened).toHaveLength(1);
    expect(notifier.shown).toHaveLength(1);
    expect(settings.saved.at(-1)?.welcomeShown).toBe(true);
  });

  it("une ouverture faite avant l'écoute (seconde instance) n'est pas doublée par l'accueil", async () => {
    const { bridge, opener, singleInstance, notifier, lifecycle } = setup({ welcomeShown: false });
    await lifecycle.start();
    singleInstance.launchSecond();
    await settle();
    listen(bridge);
    await settle();
    expect(opener.opened.length).toBeLessThanOrEqual(1);
    expect(notifier.shown).toHaveLength(1);
  });

  it("l'accueil n'est montré qu'une fois même si l'écoute est signalée deux fois", async () => {
    const { bridge, notifier, lifecycle } = setup({ welcomeShown: false });
    await lifecycle.start();
    listen(bridge);
    listen(bridge);
    await settle();
    expect(notifier.shown).toHaveLength(1);
  });

  it("un enregistrement impossible est consigné sans interrompre la coque", async () => {
    const { bridge, settings, logger, lifecycle } = setup({ welcomeShown: false });
    settings.saveFailure = new Error("disque plein");
    await lifecycle.start();
    listen(bridge);
    await settle();
    expect(logger.errors.join("\n")).toContain("disque plein");
  });
});

describe("DesktopLifecycle : mises à jour et À propos (#81)", () => {
  it("lance la vérification périodique des mises à jour au démarrage", async () => {
    const { lifecycle, updates } = setup();
    await lifecycle.start();
    expect(updates.started).toBe(1);
  });

  it("une seconde instance, qui se ferme aussitôt, ne vérifie rien", async () => {
    const { lifecycle, updates } = setup({ lock: false });
    await lifecycle.start();
    expect(updates.started).toBe(0);
  });

  it("le menu affiche les versions de l'application, du bridge et du protocole", async () => {
    const { lifecycle, tray } = setup();
    await lifecycle.start();
    const about = tray.last.find((entry) => entry.kind === "submenu");
    expect(about && "entries" in about ? about.entries : []).toContainEqual({
      kind: "label",
      text: "Open Space 1.4.0",
    });
  });
});
