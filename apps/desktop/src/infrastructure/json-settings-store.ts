import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { SettingsStore } from "../application/ports/settings-store";
import {
  DEFAULT_SHELL_SETTINGS,
  parseShellSettings,
  type ShellSettings,
} from "../domain/shell-settings";

/** Adapter du port `SettingsStore` : un fichier JSON (dossier de données de l'application). */
export class JsonSettingsStore implements SettingsStore {
  constructor(private readonly file: string) {}

  async load(): Promise<ShellSettings> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch {
      return DEFAULT_SHELL_SETTINGS;
    }
    try {
      return parseShellSettings(JSON.parse(text));
    } catch {
      // Fichier corrompu : valeurs par défaut (il sera réécrit au prochain réglage).
      return DEFAULT_SHELL_SETTINGS;
    }
  }

  /** Écriture atomique : fichier temporaire puis renommage (jamais un fichier à moitié écrit). */
  async save(settings: ShellSettings): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, this.file);
  }
}
