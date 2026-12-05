// Adapters fins des ports de la coque sur l'API d'Electron. Chacun reçoit l'objet Electron qu'il
// utilise (injecté par `interface/main/main.ts`) : testables sans lancer Electron.
import type { App, Dialog, Shell } from "electron";
import type { AppQuitter } from "../application/ports/app-quitter";
import type { FolderPicker } from "../application/ports/folder-picker";
import type { LoginItems } from "../application/ports/login-items";
import type { Scheduler } from "../application/ports/scheduler";
import type { SingleInstance } from "../application/ports/single-instance";
import type { Notifier } from "../application/ports/notifier";
import type { SystemOpener } from "../application/ports/system-opener";
import type { TrayView } from "../application/ports/tray-view";
import type { TrayMenuActionId, TrayMenuEntry } from "../domain/tray-menu";
import { toMenuTemplate } from "./tray-menu-template";

/** `requestSingleInstanceLock` : la seconde instance se ferme, la première est prévenue. */
export class ElectronSingleInstance implements SingleInstance {
  constructor(private readonly app: Pick<App, "requestSingleInstanceLock"> & ListensSecond) {}

  acquire(): boolean {
    return this.app.requestSingleInstanceLock();
  }

  onSecondInstance(listener: () => void): void {
    this.app.on("second-instance", () => listener());
  }
}
interface ListensSecond {
  on(event: "second-instance", listener: () => void): unknown;
}

/** Ce qu'on utilise d'`App` pour le démarrage à l'ouverture de session. */
export interface LoginItemsApp {
  setLoginItemSettings(settings: { openAtLogin: boolean }): void;
  getLoginItemSettings(): { openAtLogin: boolean };
}

/** Démarrage à l'ouverture de session : géré par macOS et Windows, pas par Linux. */
export class ElectronLoginItems implements LoginItems {
  constructor(
    private readonly app: LoginItemsApp,
    private readonly platform: string,
  ) {}

  isSupported(): boolean {
    return this.platform === "darwin" || this.platform === "win32";
  }

  isEnabled(): boolean {
    return this.isSupported() && this.app.getLoginItemSettings().openAtLogin;
  }

  set(enabled: boolean): void {
    if (!this.isSupported()) return;
    this.app.setLoginItemSettings({ openAtLogin: enabled });
  }
}

export class ElectronFolderPicker implements FolderPicker {
  constructor(private readonly dialog: Pick<Dialog, "showOpenDialog">) {}

  async pick(current: string): Promise<string | null> {
    const result = await this.dialog.showOpenDialog({
      title: "Racine des espaces de travail",
      defaultPath: current,
      properties: ["openDirectory", "createDirectory"],
    });
    return result.canceled ? null : (result.filePaths[0] ?? null);
  }
}

export class ElectronSystemOpener implements SystemOpener {
  constructor(
    private readonly shell: Pick<Shell, "openExternal" | "openPath" | "showItemInFolder">,
    private readonly logFile: string,
  ) {}

  async openExternal(url: string): Promise<void> {
    let protocol: string;
    try {
      protocol = new URL(url).protocol;
    } catch {
      // Jamais l'URL dans le message : elle peut porter un code de lien (#80).
      throw new Error("URL invalide");
    }
    // Jamais `file:`, `javascript:`, `smb:`… : seule une page web est ouverte.
    if (protocol !== "http:" && protocol !== "https:") {
      throw new Error("Protocole refusé (http ou https attendu)");
    }
    await this.shell.openExternal(url);
  }

  async showLogs(): Promise<void> {
    const error = await this.shell.openPath(this.logFile);
    // Aucune application pour ouvrir un .log : on le montre dans son dossier.
    if (error !== "") this.shell.showItemInFolder(this.logFile);
  }
}

/** Ce qu'on utilise d'un `Tray` d'Electron. */
export interface TrayLike<Menu> {
  setContextMenu(menu: Menu): void;
}

/** Icône de la barre de menus / zone de notification : le menu est reconstruit à chaque rendu. */
export class ElectronTrayView<Menu> implements TrayView {
  constructor(
    private readonly tray: TrayLike<Menu>,
    private readonly buildMenu: (template: ReturnType<typeof toMenuTemplate>) => Menu,
    private readonly onAction: (id: TrayMenuActionId) => void,
  ) {}

  render(menu: readonly TrayMenuEntry[]): void {
    this.tray.setContextMenu(this.buildMenu(toMenuTemplate(menu, this.onAction)));
  }
}

/** Ce qu'on utilise de `Notification` d'Electron. */
export interface NotificationLike {
  isSupported(): boolean;
  new (options: { title: string; body: string }): { show(): void };
}

/** Notifications du système ; sans effet si elles ne sont pas prises en charge. */
export class ElectronNotifier implements Notifier {
  constructor(private readonly notification: NotificationLike) {}

  notify(title: string, body: string): void {
    if (!this.notification.isSupported()) return;
    new this.notification({ title, body }).show();
  }
}

export class ElectronAppQuitter implements AppQuitter {
  constructor(private readonly app: Pick<App, "exit">) {}

  exit(): void {
    this.app.exit(0);
  }
}

export class SystemScheduler implements Scheduler {
  schedule(delayMs: number, task: () => void): () => void {
    const timer = setTimeout(task, delayMs);
    return () => clearTimeout(timer);
  }
}
