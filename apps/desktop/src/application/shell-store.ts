import { DEFAULT_SHELL_SETTINGS, type ShellSettings } from "../domain/shell-settings";
import { initialShellState, type ShellState } from "../domain/shell-state";

/** Détient l'état de la coque et ses réglages ; prévient les abonnés (l'icône) à chaque changement. */
export class ShellStore {
  private state: ShellState = initialShellState;
  private settings: ShellSettings = DEFAULT_SHELL_SETTINGS;
  private readonly listeners = new Set<() => void>();

  getState(): ShellState {
    return this.state;
  }

  getSettings(): ShellSettings {
    return this.settings;
  }

  update(transition: (state: ShellState) => ShellState): void {
    this.state = transition(this.state);
    this.notify();
  }

  setSettings(settings: ShellSettings): void {
    this.settings = settings;
    this.notify();
  }

  /** Renvoie la fonction de désabonnement. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
