import { withLaunchAtLogin, withWelcomeShown } from "../domain/shell-settings";
import { buildTrayMenu, type AboutInfo } from "../domain/tray-menu";
import type { BridgeSupervisor } from "./bridge-supervisor";
import { errorMessage } from "./error-message";
import type { OpenOpenSpace } from "./open-open-space";
import type { AppQuitter } from "./ports/app-quitter";
import type { Notifier } from "./ports/notifier";
import type { LoginItems } from "./ports/login-items";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";
import type { SettingsStore } from "./ports/settings-store";
import type { SingleInstance } from "./ports/single-instance";
import type { TrayView } from "./ports/tray-view";
import type { ShellStore } from "./shell-store";

export interface DesktopLifecycleDeps {
  /** Vérification des mises à jour de l'application (#81), lancée une fois la coque démarrée. */
  updates: { startPeriodicChecks(): void };
  /** Versions affichées dans « À propos » (#81). */
  about: AboutInfo;
  singleInstance: SingleInstance;
  settings: SettingsStore;
  store: ShellStore;
  supervisor: BridgeSupervisor;
  tray: TrayView;
  quitter: AppQuitter;
  openOpenSpace: OpenOpenSpace;
  loginItems: LoginItems;
  notifier: Notifier;
  scheduler: Scheduler;
  /** Plateforme (`process.platform`) : choisit « barre de menus » (macOS) ou « zone de notification ». */
  platform: string;
  documentsDir: string;
  logger: Logger;
}

/** Attente maximale de l'écoute du bridge avant l'accueil du premier lancement. */
const WELCOME_LISTEN_TIMEOUT_MS = 20_000;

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
          about: this.deps.about,
        }),
      );
    store.subscribe(render);
    render();
    supervisor.start();
    this.deps.updates.startPeriodicChecks();
    // L'accueil ne bloque pas le démarrage : il attend l'écoute du bridge en arrière-plan.
    if (!store.getSettings().welcomeShown) void this.welcome();
    return "started";
  }

  /**
   * Accueil du premier lancement (#80) : la coque n'a ni fenêtre ni icône dans le Dock, rien ne montre
   * qu'elle tourne. Une fois le bridge à l'écoute : Open Space s'ouvre déjà relié, une notification
   * indique où est l'icône, puis `welcomeShown` est enregistré. Bridge en échec ou pas à l'écoute après
   * 20 s : rien, l'accueil est retenté au prochain lancement.
   */
  private async welcome(): Promise<void> {
    const { store, settings, openOpenSpace, notifier, platform, logger } = this.deps;
    if (!(await this.waitForListening())) return;
    // Une ouverture déjà faite (clic, seconde instance) ne doit pas donner un second onglet.
    if (!openOpenSpace.hasOpened()) await openOpenSpace.execute();
    const place = platform === "darwin" ? "la barre de menus" : "la zone de notification";
    notifier.notify(
      `Open Space tourne dans ${place}`,
      "Cliquez sur l'icône pour rouvrir Open Space",
    );
    store.setSettings(withWelcomeShown(store.getSettings()));
    try {
      await settings.save(store.getSettings());
    } catch (error) {
      logger.error(`Réglages non enregistrés : ${errorMessage(error)}`);
    }
  }

  /** Vrai dès que le bridge écoute ; faux s'il échoue, s'arrête ou n'écoute pas sous 20 s. */
  private waitForListening(): Promise<boolean> {
    const { store, scheduler } = this.deps;
    return new Promise<boolean>((resolve) => {
      let unsubscribe = () => {};
      let cancel = () => {};
      const finish = (listening: boolean) => {
        unsubscribe();
        cancel();
        resolve(listening);
      };
      const check = (): boolean => {
        const { phase } = store.getState();
        if (phase === "listening") finish(true);
        else if (phase === "failed" || phase === "stopping" || phase === "stopped") finish(false);
        else return false;
        return true;
      };
      if (check()) return;
      unsubscribe = store.subscribe(() => void check());
      cancel = scheduler.schedule(WELCOME_LISTEN_TIMEOUT_MS, () => finish(false));
    });
  }
}
