import path from "node:path";
import type { PluginInstall } from "../../domain/tools/discovery/server-declaration";
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Chemin absolu (POSIX ou Windows) : un chemin relatif ne désigne rien de sûr. */
const isAbsolutePath = (value: string): boolean =>
  path.posix.isAbsolute(value) || path.win32.isAbsolute(value);

function parseInstall(plugin: string, raw: unknown): PluginInstall | undefined {
  if (!isRecord(raw)) return undefined;
  const install: PluginInstall = { plugin };
  // Une version vide ou d'espaces n'est pas une version : ignorée.
  if (typeof raw.version === "string" && raw.version.trim() !== "") {
    install.version = raw.version.trim();
  }
  if (typeof raw.installPath === "string" && isAbsolutePath(raw.installPath)) {
    install.installPath = raw.installPath;
  }
  return install;
}

/**
 * Registre des plugins installés de Claude Code (`installed_plugins.json`), format versionné :
 *  - v2 : `{ version: 2, plugins: { "nom@marketplace": [ { scope, installPath, version, … } ] } }` ;
 *  - v1 (ancien) : `{ version: 1, plugins: { "nom@marketplace": { installPath, version, … } } }`.
 * Une version inconnue est refusée (`undefined` : état `invalid`) : mieux vaut ne rien lister que
 * mal lire un format que l'on ne connaît pas. Les chemins ne quittent jamais le bridge.
 */
export function parseInstalledPlugins(data: unknown): PluginInstall[] | undefined {
  if (!isRecord(data) || !isRecord(data.plugins)) return undefined;
  const installs: PluginInstall[] = [];
  if (data.version === 2) {
    for (const [plugin, records] of Object.entries(data.plugins)) {
      if (!Array.isArray(records)) return undefined;
      for (const record of records as unknown[]) {
        const install = parseInstall(plugin, record);
        if (install) installs.push(install);
      }
    }
    return installs;
  }
  if (data.version === 1) {
    for (const [plugin, record] of Object.entries(data.plugins)) {
      const install = parseInstall(plugin, record);
      if (install) installs.push(install);
    }
    return installs;
  }
  return undefined;
}
