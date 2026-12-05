import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import type {
  BrowserInstaller,
  BrowserInstallResult,
} from "../../application/ports/browser-installer";

/** Signature de `execFile` utilisée ici (remplaçable dans les tests). */
export type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: {
    env: NodeJS.ProcessEnv;
    signal: AbortSignal;
    timeout: number;
    windowsHide: boolean;
  },
  callback: (error: Error | null, stdout: string, stderr: string) => void,
) => unknown;

export interface PlaywrightBrowserInstallerOptions {
  /** Dossier d'installation (`PLAYWRIGHT_BROWSERS_PATH`) : `~/.open-space/browsers`. */
  directory: string;
  execFile?: ExecFileFn;
  /** Programme Node qui lance l'installeur (le Node courant par défaut). */
  nodePath?: string;
  /** Script d'installation de `playwright-core` (résolu depuis les dépendances par défaut). */
  cliPath?: string;
  env?: NodeJS.ProcessEnv;
  /**
   * Le « Node » est un binaire Electron (processus utilitaire) : `ELECTRON_RUN_AS_NODE=1` le fait
   * se comporter comme Node au lieu de relancer l'application. Défaut : Electron détecté.
   */
  runAsNode?: boolean;
}

/** Au plus quinze minutes pour télécharger (connexion lente), puis abandon. */
const INSTALL_TIMEOUT_MS = 15 * 60_000;

/** Script `cli.js` de `playwright-core` (non exporté par le paquet : chemin relatif à son manifeste). */
function resolvePlaywrightCli(): string {
  const manifest = createRequire(import.meta.url).resolve("playwright-core/package.json");
  return path.join(path.dirname(manifest), "cli.js");
}

/**
 * Télécharge Chromium avec `playwright-core install chromium`, lancé par `execFile` : un programme
 * et des arguments fixes, JAMAIS de shell. Le dossier d'installation est celui du bridge, pas le
 * cache partagé de l'utilisateur.
 */
export class PlaywrightBrowserInstaller implements BrowserInstaller {
  readonly directory: string;
  private readonly run: ExecFileFn;

  constructor(private readonly options: PlaywrightBrowserInstallerOptions) {
    this.directory = options.directory;
    this.run = options.execFile ?? (execFile as unknown as ExecFileFn);
  }

  install(signal: AbortSignal): Promise<BrowserInstallResult> {
    if (signal.aborted) return Promise.resolve({ ok: false });
    const nodePath = this.options.nodePath ?? process.execPath;
    const cliPath = this.options.cliPath ?? resolvePlaywrightCli();
    return new Promise((resolve) => {
      this.run(
        nodePath,
        [cliPath, "install", "--no-shell", "chromium"],
        {
          env: {
            ...(this.options.env ?? process.env),
            PLAYWRIGHT_BROWSERS_PATH: this.directory,
            ...((this.options.runAsNode ?? Boolean(process.versions.electron))
              ? { ELECTRON_RUN_AS_NODE: "1" }
              : {}),
          },
          signal,
          timeout: INSTALL_TIMEOUT_MS,
          windowsHide: true,
        },
        (error) => resolve({ ok: !error }),
      );
    });
  }
}
