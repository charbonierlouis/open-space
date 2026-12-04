import { execFile } from "node:child_process";
import path from "node:path";
import type { FileRevealer } from "../../application/ports/file-revealer";

/** Signature utile de `execFile` (sans shell) : injectable pour tester sans lancer de programme. */
export type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: { timeout: number; windowsHide: true; windowsVerbatimArguments?: boolean },
  callback: (error: (Error & { code?: unknown }) | null) => void,
) => void;

const nodeExecFile: ExecFileFn = (file, args, options, callback) => {
  execFile(file, [...args], options, (error) => callback(error));
};

/** Durée maximale du programme lancé : l'explorateur rend la main tout de suite. */
const REVEAL_TIMEOUT_MS = 10_000;

export interface SystemFileRevealerOptions {
  platform?: NodeJS.Platform;
  exec?: ExecFileFn;
}

/**
 * Adapter du port `FileRevealer` : lance l'explorateur de fichiers du système par `execFile`, sans
 * shell (le chemin est un argument, jamais une ligne de commande). macOS : `open -R` ; Windows :
 * `explorer.exe /select,"<fichier>"` (un seul argument verbatim : explorer découpe sur les virgules) ; Linux : `xdg-open` sur le DOSSIER (ouvrir le fichier lui-même
 * l'exécuterait ou l'ouvrirait dans une application).
 */
export class SystemFileRevealer implements FileRevealer {
  private readonly platform: NodeJS.Platform;
  private readonly exec: ExecFileFn;

  constructor(options: SystemFileRevealerOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.exec = options.exec ?? nodeExecFile;
  }

  reveal(file: string): Promise<"revealed" | "unavailable"> {
    // `"` est interdit dans un nom Windows : sa présence trahit un chemin forgé.
    if (this.platform === "win32" && file.includes('"')) return Promise.resolve("unavailable");
    const [program, args] = this.command(file);
    const options = {
      timeout: REVEAL_TIMEOUT_MS,
      windowsHide: true,
      ...(this.platform === "win32" ? { windowsVerbatimArguments: true } : {}),
    } as const;
    return new Promise((resolve) => {
      try {
        this.exec(program, args, options, (error) => {
          if (error === null) return resolve("revealed");
          // `explorer.exe` renvoie 1 même quand la fenêtre s'ouvre : seul un échec de lancement compte.
          const launched = this.platform === "win32" && typeof error.code === "number";
          resolve(launched ? "revealed" : "unavailable");
        });
      } catch {
        resolve("unavailable");
      }
    });
  }

  private command(file: string): [string, readonly string[]] {
    switch (this.platform) {
      case "darwin":
        return ["open", ["-R", file]];
      case "win32":
        return ["explorer.exe", [`/select,"${file}"`]];
      default:
        return ["xdg-open", [path.dirname(file)]];
    }
  }
}
