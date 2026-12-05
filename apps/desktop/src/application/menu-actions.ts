import type { TrayMenuActionId } from "../domain/tray-menu";
import {
  effectiveWorkspaceRoot,
  withLaunchAtLogin,
  withWorkspaceRoot,
} from "../domain/shell-settings";
import { claudeSessionReconnecting } from "../domain/shell-state";
import type { BridgeSupervisor } from "./bridge-supervisor";
import { errorMessage } from "./error-message";
import type { OpenOpenSpace } from "./open-open-space";
import type { ClaudeLogin } from "./ports/claude-login";
import type { FolderPicker } from "./ports/folder-picker";
import type { LoginItems } from "./ports/login-items";
import type { Logger } from "./ports/logger";
import type { SettingsStore } from "./ports/settings-store";
import type { SystemOpener } from "./ports/system-opener";
import type { QuitShell } from "./quit-shell";
import type { ShellStore } from "./shell-store";

export interface MenuActionsDeps {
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
}

/** Cas d'usage déclenchés par les entrées du menu de l'icône. */
export class MenuActions {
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
   * Lance la reconnexion (`/login`) et lève l'avertissement : le bridge ne sait pas détecter que la
   * connexion a abouti, l'avertissement revient donc au prochain refus d'authentification.
   */
  private async reconnectClaude(): Promise<void> {
    const { claudeLogin, store, logger } = this.deps;
    try {
      await claudeLogin.start();
      store.update(claudeSessionReconnecting);
    } catch (error) {
      logger.error(`Impossible de lancer la reconnexion à Claude : ${errorMessage(error)}`);
    }
  }
}
