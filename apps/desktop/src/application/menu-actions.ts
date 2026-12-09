import type { TrayMenuActionId } from "../domain/tray-menu";
import {
  effectiveWorkspaceRoot,
  withLaunchAtLogin,
  withWorkspaceRoot,
} from "../domain/shell-settings";
import { claudeLoginCanHelp, claudeSessionReconnecting } from "../domain/shell-state";
import type { BridgeSupervisor } from "./bridge-supervisor";
import { errorMessage } from "./error-message";
import type { OpenOpenSpace } from "./open-open-space";
import type { ClaudeLogin } from "./ports/claude-login";
import type { FolderPicker } from "./ports/folder-picker";
import type { LoginItems } from "./ports/login-items";
import type { Logger } from "./ports/logger";
import type { Scheduler } from "./ports/scheduler";
import type { SettingsStore } from "./ports/settings-store";
import type { SystemOpener } from "./ports/system-opener";
import type { QuitShell } from "./quit-shell";
import type { ShellStore } from "./shell-store";

export interface MenuActionsDeps {
  /** Redémarrage pour installer la mise à jour téléchargée (#81). */
  updates: { restartToUpdate(): Promise<void> };
  store: ShellStore;
  supervisor: BridgeSupervisor;
  settings: SettingsStore;
  opener: SystemOpener;
  openOpenSpace: OpenOpenSpace;
  folderPicker: FolderPicker;
  loginItems: LoginItems;
  claudeLogin: ClaudeLogin;
  quit: QuitShell;
  documentsDir: string;
  logger: Logger;
  /** Minuteries des contrôles rapprochés après une reconnexion (#157). */
  scheduler: Scheduler;
}

/** Après « Se reconnecter à Claude… » : un contrôle toutes les 10 s pendant 5 min (#157). */
export const RECONNECT_CHECK_INTERVAL_MS = 10_000;
export const RECONNECT_CHECK_COUNT = 30;

/** Cas d'usage déclenchés par les entrées du menu de l'icône. */
export class MenuActions {
  private cancelReconnectChecks: () => void = () => {};

  constructor(private readonly deps: MenuActionsDeps) {}

  async handle(id: TrayMenuActionId): Promise<void> {
    switch (id) {
      case "open":
        return this.deps.openOpenSpace.execute();
      case "chooseWorkspaceRoot":
        return this.chooseWorkspaceRoot();
      case "toggleLaunchAtLogin":
        return this.toggleLaunchAtLogin();
      case "showLogs":
        return this.deps.opener.showLogs();
      case "reconnectClaude":
        return this.reconnectClaude();
      case "restartBridge":
        return this.deps.supervisor.restart();
      case "installUpdate":
        return this.deps.updates.restartToUpdate();
      case "quit":
        return this.deps.quit.execute();
    }
  }

  /** Change la racine des espaces de travail : réglage enregistré, bridge redémarré avec la nouvelle. */
  private async chooseWorkspaceRoot(): Promise<void> {
    const { store, folderPicker, settings, supervisor, documentsDir } = this.deps;
    const current = effectiveWorkspaceRoot(store.getSettings(), documentsDir);
    const chosen = await folderPicker.pick(current);
    if (chosen === null || chosen === current) return;
    const next = withWorkspaceRoot(store.getSettings(), chosen);
    // Réglage enregistré d'abord : si l'écriture échoue, rien ne change (ni état, ni bridge).
    await settings.save(next);
    store.setSettings(next);
    await supervisor.restart();
  }

  private async toggleLaunchAtLogin(): Promise<void> {
    const { store, loginItems, settings } = this.deps;
    if (!loginItems.isSupported()) return;
    const next = withLaunchAtLogin(store.getSettings(), !store.getSettings().launchAtLogin);
    await settings.save(next);
    loginItems.set(next.launchAtLogin);
    store.setSettings(next);
  }

  /**
   * Lance la reconnexion (`/login`). L'avertissement reste affiché jusqu'à ce qu'un contrôle voie la
   * session revenue (#157) : un contrôle toutes les 10 s pendant 5 min, arrêté dès que c'est le cas
   * (le Terminal ouvert pour `/login` ne peut pas être observé).
   */
  private async reconnectClaude(): Promise<void> {
    const { claudeLogin, store, logger } = this.deps;
    try {
      await claudeLogin.start();
      store.update(claudeSessionReconnecting);
      this.scheduleReconnectChecks(RECONNECT_CHECK_COUNT);
    } catch (error) {
      logger.error(`Impossible de lancer la reconnexion à Claude : ${errorMessage(error)}`);
    }
  }

  private scheduleReconnectChecks(remaining: number): void {
    const { scheduler, store, supervisor } = this.deps;
    this.cancelReconnectChecks();
    if (remaining <= 0) return;
    this.cancelReconnectChecks = scheduler.schedule(RECONNECT_CHECK_INTERVAL_MS, () => {
      if (!claudeLoginCanHelp(store.getState())) return;
      supervisor.checkClaudeSignIn();
      this.scheduleReconnectChecks(remaining - 1);
    });
  }
}
