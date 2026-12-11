import type { SystemBrowserOpener } from "../../application/ports/system-browser-opener";
import { LOCAL_TOOL_HOSTS } from "@open-space/shared/domain";
import { spawn } from "node:child_process";

/** Processus lancé : seuls `spawn`, `error` et `unref` servent (injectable pour les tests). */
export interface SpawnedProcess {
  once(event: "spawn" | "error", listener: () => void): unknown;
  unref(): void;
}

/** Signature utile de `spawn` : sans shell, détaché, sans flux. */
export type SpawnFn = (
  file: string,
  args: readonly string[],
  options: { detached: true; stdio: "ignore"; windowsHide: true },
) => SpawnedProcess;

const nodeSpawn: SpawnFn = (file, args, options) => spawn(file, [...args], options);

const MAX_URL_LENGTH = 8_192;
// eslint-disable-next-line no-control-regex -- le motif cible précisément les espaces et caractères de contrôle
const UNSAFE_CHARACTERS = /[\s\u0000-\u001f\u007f]/;

export interface ExecFileSystemBrowserOpenerOptions {
  platform?: NodeJS.Platform;
  spawn?: SpawnFn;
}

/** Adresse qu'on accepte d'ouvrir : https, ou http de bouclage ; sans identifiants ni caractère de contrôle. */
function isOpenable(url: string): boolean {
  if (url.length === 0 || url.length > MAX_URL_LENGTH || UNSAFE_CHARACTERS.test(url)) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.username !== "" || parsed.password !== "") return false;
  return (
    parsed.protocol === "https:" ||
    (parsed.protocol === "http:" && LOCAL_TOOL_HOSTS.includes(parsed.hostname))
  );
}

/**
 * Ouvre une page dans le navigateur par défaut, par `spawn` SANS shell (détaché, sans flux) : l'adresse est un seul
 * argument, jamais une ligne de commande. macOS : `open` ; Windows : `rundll32 url.dll,
 * FileProtocolHandler` ; ailleurs : `xdg-open`. Seules les adresses https (ou http de bouclage) sont
 * ouvertes : jamais `file:`, `javascript:` ni un argument qui ressemble à une option.
 */
export class ExecFileSystemBrowserOpener implements SystemBrowserOpener {
  private readonly platform: NodeJS.Platform;
  private readonly spawn: SpawnFn;

  constructor(options: ExecFileSystemBrowserOpenerOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.spawn = options.spawn ?? nodeSpawn;
  }

  open(url: string): Promise<"opened" | "unavailable"> {
    if (!isOpenable(url)) return Promise.resolve("unavailable");
    const [program, args] = this.command(url);
    return new Promise((resolve) => {
      try {
        const child = this.spawn(program, args, {
          detached: true,
          stdio: "ignore",
          windowsHide: true,
        });
        // Un `xdg-open` qui reste vivant ne bloque rien : réussi dès le lancement, puis libéré.
        child.once("spawn", () => resolve("opened"));
        child.once("error", () => resolve("unavailable"));
        child.unref();
      } catch {
        resolve("unavailable");
      }
    });
  }

  private command(url: string): [string, readonly string[]] {
    switch (this.platform) {
      case "darwin":
        return ["open", [url]];
      case "win32":
        return ["rundll32.exe", ["url.dll,FileProtocolHandler", url]];
      default:
        return ["xdg-open", [url]];
    }
  }
}
