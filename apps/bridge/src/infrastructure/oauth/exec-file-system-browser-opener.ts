import type { SystemBrowserOpener } from "../../application/ports/system-browser-opener";
import { LOCAL_TOOL_HOSTS } from "@open-space/shared/domain";
import { execFile } from "node:child_process";
import type { ExecFileFn } from "../system/system-file-revealer";

const nodeExecFile: ExecFileFn = (file, args, options, callback) => {
  execFile(file, [...args], options, (error) => callback(error));
};

/** Le navigateur rend la main tout de suite ; au-delà, le lancement est abandonné. */
const OPEN_TIMEOUT_MS = 10_000;
const MAX_URL_LENGTH = 8_192;
// eslint-disable-next-line no-control-regex -- le motif cible précisément les espaces et caractères de contrôle
const UNSAFE_CHARACTERS = /[\s\u0000-\u001f\u007f]/;

export interface ExecFileSystemBrowserOpenerOptions {
  platform?: NodeJS.Platform;
  exec?: ExecFileFn;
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
 * Ouvre une page dans le navigateur par défaut, par `execFile` SANS shell : l'adresse est un seul
 * argument, jamais une ligne de commande. macOS : `open` ; Windows : `rundll32 url.dll,
 * FileProtocolHandler` ; ailleurs : `xdg-open`. Seules les adresses https (ou http de bouclage) sont
 * ouvertes : jamais `file:`, `javascript:` ni un argument qui ressemble à une option.
 */
export class ExecFileSystemBrowserOpener implements SystemBrowserOpener {
  private readonly platform: NodeJS.Platform;
  private readonly exec: ExecFileFn;

  constructor(options: ExecFileSystemBrowserOpenerOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.exec = options.exec ?? nodeExecFile;
  }

  open(url: string): Promise<"opened" | "unavailable"> {
    if (!isOpenable(url)) return Promise.resolve("unavailable");
    const [program, args] = this.command(url);
    return new Promise((resolve) => {
      try {
        this.exec(program, args, { timeout: OPEN_TIMEOUT_MS, windowsHide: true }, (error) =>
          resolve(error === null ? "opened" : "unavailable"),
        );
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
