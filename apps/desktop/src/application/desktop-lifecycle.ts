import { withLaunchAtLogin } from "../domain/shell-settings";
import { buildTrayMenu } from "../domain/tray-menu";
import type { BridgeSupervisor } from "./bridge-supervisor";
import { errorMessage } from "./error-message";
import type { OpenOpenSpace } from "./open-open-space";
import type { AppQuitter } from "./ports/app-quitter";
import type { LoginItems } from "./ports/login-items";
import type { Logger } from "./ports/logger";
import type { SettingsStore } from "./ports/settings-store";
import type { SingleInstance } from "./ports/single-instance";
import type { TrayView } from "./ports/tray-view";
import type { ShellStore } from "./shell-store";

export interface DesktopLifecycleDeps {
  singleInstance: SingleInstance;
  settings: SettingsStore;
  store: ShellStore;
  supervisor: BridgeSupervisor;
  tray: TrayView;
  quitter: AppQuitter;
  openOpenSpace: OpenOpenSpace;
  loginItems: LoginItems;
  documentsDir: string;
  logger: Logger;
}

/** Démarrage de la coque : instance unique, réglages, icône, bridge. */
export class DesktopLifecycle {
  constructor(private readonly deps: DesktopLifecycleDeps) {}

  /** `already-running` : une autre instance tient le verrou, celle-ci se ferme aussitôt. */
  async start(): Promise<"started" | "already-running"> {
    const { singleInstance, quitter, settings, store, supervisor, tray, logger } = this.deps;
    if (!singleInstance.acquire()) {
      quitter.exit();
      return "already-running";
    }
    // Une deuxième ouverture réaffiche la première : l'app web s'ouvre, l'icône reste.
    singleInstance.onSecondInstance(() => {
      logger.info("Seconde instance détectée : Open Space est réaffiché.");
      void this.deps.openOpenSpace.execute();
    });
    try {
      store.setSettings(await settings.load());
    } catch (error) {
      logger.error(`Réglages illisibles, valeurs par défaut : ${errorMessage(error)}`);
    }
    // Le système fait foi pour le démarrage à l'ouverture de session (réglable hors de l'app).
    if (this.deps.loginItems.isSupported()) {
      store.setSettings(withLaunchAtLogin(store.getSettings(), this.deps.loginItems.isEnabled()));
    }
    const render = () =>
      tray.render(
        buildTrayMenu({
          state: store.getState(),
          settings: store.getSettings(),
          documentsDir: this.deps.documentsDir,
          launchAtLoginSupported: this.deps.loginItems.isSupported(),
        }),
      );
    store.subscribe(render);
    render();
    supervisor.start();
    return "started";
  }
}
