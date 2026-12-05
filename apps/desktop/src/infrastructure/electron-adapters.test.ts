import { describe, expect, it, vi } from "vitest";
import {
  ElectronAppQuitter,
  ElectronFolderPicker,
  ElectronLoginItems,
  ElectronNotifier,
  ElectronSingleInstance,
  ElectronSystemOpener,
  ElectronTrayView,
  SystemScheduler,
} from "./electron-adapters";

describe("ElectronSingleInstance", () => {
  it("prend le verrou et relaie la seconde instance", () => {
    let secondInstance: () => void = () => {};
    const app = {
      requestSingleInstanceLock: vi.fn(() => true),
      on: vi.fn((_event: "second-instance", listener: () => void) => {
        secondInstance = listener;
      }),
    };
    const single = new ElectronSingleInstance(app);
    expect(single.acquire()).toBe(true);
    const listener = vi.fn();
    single.onSecondInstance(listener);
    secondInstance();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("refuse quand une autre instance tient le verrou", () => {
    const app = { requestSingleInstanceLock: () => false, on: () => {} };
    expect(new ElectronSingleInstance(app).acquire()).toBe(false);
  });
});

describe("ElectronLoginItems", () => {
  const app = (openAtLogin = false) => ({
    setLoginItemSettings: vi.fn(),
    getLoginItemSettings: vi.fn(() => ({ openAtLogin })),
  });

  it.each([
    ["darwin", true],
    ["win32", true],
    ["linux", false],
  ])("support sous %s : %s", (platform, supported) => {
    expect(new ElectronLoginItems(app(), platform).isSupported()).toBe(supported);
  });

  it("lit l'état réel du système, faux là où il n'est pas géré", () => {
    expect(new ElectronLoginItems(app(true), "win32").isEnabled()).toBe(true);
    expect(new ElectronLoginItems(app(false), "darwin").isEnabled()).toBe(false);
    expect(new ElectronLoginItems(app(true), "linux").isEnabled()).toBe(false);
  });

  it("active le démarrage à l'ouverture de session", () => {
    const a = app();
    new ElectronLoginItems(a, "darwin").set(true);
    expect(a.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true });
  });

  it("n'appelle jamais le système là où il n'est pas géré", () => {
    const a = app();
    new ElectronLoginItems(a, "linux").set(true);
    expect(a.setLoginItemSettings).not.toHaveBeenCalled();
  });
});

describe("ElectronFolderPicker", () => {
  it("renvoie le dossier choisi, la boîte s'ouvrant sur la racine courante", async () => {
    const dialog = {
      showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ["/work/os"] })),
    };
    expect(await new ElectronFolderPicker(dialog).pick("/home/ada/Documents")).toBe("/work/os");
    expect(dialog.showOpenDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: "/home/ada/Documents",
        properties: expect.arrayContaining(["openDirectory"]),
      }),
    );
  });

  it("renvoie null quand l'utilisateur annule", async () => {
    const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) };
    expect(await new ElectronFolderPicker(dialog).pick("/x")).toBeNull();
  });
});

describe("ElectronSystemOpener", () => {
  const shell = (openPathError = "") => ({
    openExternal: vi.fn(async () => {}),
    openPath: vi.fn(async () => openPathError),
    showItemInFolder: vi.fn(),
  });

  it("ouvre une URL http(s)", async () => {
    const s = shell();
    await new ElectronSystemOpener(s, "/logs/open-space.log").openExternal("https://example.com/");
    expect(s.openExternal).toHaveBeenCalledWith("https://example.com/");
  });

  it.each(["file:///etc/passwd", "javascript:alert(1)", "smb://serveur/partage", "pas une url"])(
    "refuse d'ouvrir %s",
    async (url) => {
      const s = shell();
      await expect(new ElectronSystemOpener(s, "/l").openExternal(url)).rejects.toThrow();
      expect(s.openExternal).not.toHaveBeenCalled();
    },
  );

  it("ouvre le fichier des journaux, sinon le montre dans son dossier", async () => {
    const ok = shell();
    await new ElectronSystemOpener(ok, "/logs/open-space.log").showLogs();
    expect(ok.openPath).toHaveBeenCalledWith("/logs/open-space.log");
    expect(ok.showItemInFolder).not.toHaveBeenCalled();

    const ko = shell("aucune application");
    await new ElectronSystemOpener(ko, "/logs/open-space.log").showLogs();
    expect(ko.showItemInFolder).toHaveBeenCalledWith("/logs/open-space.log");
  });
});

describe("ElectronTrayView", () => {
  it("remplace le menu de l'icône à chaque rendu", () => {
    const tray = { setContextMenu: vi.fn() };
    const built: unknown[] = [];
    const view = new ElectronTrayView(
      tray,
      (template) => {
        built.push(template);
        return { menu: built.length };
      },
      () => {},
    );
    view.render([{ kind: "label", text: "État" }]);
    view.render([{ kind: "label", text: "Autre" }]);
    expect(built).toHaveLength(2);
    expect(tray.setContextMenu).toHaveBeenLastCalledWith({ menu: 2 });
  });

  it("relaie le clic d'une entrée à l'action", () => {
    const onAction = vi.fn();
    let template: Array<{ click?: () => void }> = [];
    const view = new ElectronTrayView(
      { setContextMenu: () => {} },
      (t) => {
        template = t as typeof template;
        return {};
      },
      onAction,
    );
    view.render([{ kind: "action", id: "open", text: "Ouvrir" }]);
    template[0]?.click?.();
    expect(onAction).toHaveBeenCalledWith("open");
  });
});

describe("ElectronAppQuitter", () => {
  it("termine l'application avec le code 0", () => {
    const app = { exit: vi.fn() };
    new ElectronAppQuitter(app).exit();
    expect(app.exit).toHaveBeenCalledWith(0);
  });
});

describe("SystemScheduler", () => {
  it("déclenche la tâche et permet de l'annuler", () => {
    vi.useFakeTimers();
    try {
      const scheduler = new SystemScheduler();
      const task = vi.fn();
      scheduler.schedule(100, task);
      const cancelled = vi.fn();
      scheduler.schedule(100, cancelled)();
      vi.advanceTimersByTime(100);
      expect(task).toHaveBeenCalledTimes(1);
      expect(cancelled).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("ElectronNotifier", () => {
  const fakeNotification = (supported: boolean) => {
    const shown: Array<{ title: string; body: string }> = [];
    class FakeNotification {
      static isSupported() {
        return supported;
      }
      constructor(private readonly options: { title: string; body: string }) {}
      show() {
        shown.push(this.options);
      }
    }
    return { shown, Notification: FakeNotification };
  };

  it("affiche une notification du système", () => {
    const { shown, Notification } = fakeNotification(true);
    new ElectronNotifier(Notification).notify("Titre", "Corps");
    expect(shown).toEqual([{ title: "Titre", body: "Corps" }]);
  });

  it("sans effet (ni erreur) quand les notifications ne sont pas prises en charge", () => {
    const { shown, Notification } = fakeNotification(false);
    expect(() => new ElectronNotifier(Notification).notify("Titre", "Corps")).not.toThrow();
    expect(shown).toEqual([]);
  });
});
