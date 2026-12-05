import type { ShellSettings } from "../../domain/shell-settings";

export interface SettingsStore {
  /** Réglages enregistrés, ou ceux par défaut s'il n'y en a pas (ou s'ils sont illisibles). */
  load(): Promise<ShellSettings>;
  save(settings: ShellSettings): Promise<void>;
}
