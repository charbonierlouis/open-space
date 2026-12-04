import { statSync, readdirSync } from "node:fs";
import path from "node:path";
import type { BrowserLocator } from "../../application/ports/browser-locator";

/** Accès au disque du localisateur (remplaçable dans les tests). */
export interface LocatorFs {
  /** Fichier (liens suivis) existant. */
  isFile(file: string): boolean;
  /** Noms des sous-dossiers, `[]` si le dossier est illisible ou absent. */
  directories(dir: string): string[];
}

export const nodeLocatorFs: LocatorFs = {
  isFile(file) {
    try {
      return statSync(file).isFile();
    } catch {
      return false;
    }
  },
  directories(dir) {
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  },
};

export interface FsBrowserLocatorOptions {
  /** Dossier des navigateurs téléchargés par le bridge (`~/.open-space/browsers`). */
  browsersDir: string;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  fs?: LocatorFs;
}

/** Variable qui désigne l'exécutable à lancer (tests, application de bureau). */
export const BROWSER_EXECUTABLE_ENV = "OPEN_SPACE_BROWSER_EXECUTABLE";

const LINUX_BROWSERS = [
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/opt/google/chrome/chrome",
  "/usr/bin/microsoft-edge",
  "/usr/bin/microsoft-edge-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/snap/bin/chromium",
];

const MAC_BROWSERS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
];

/** Chemins de Chrome et d'Edge sous Windows, d'après les variables d'environnement. */
function windowsBrowsers(env: NodeJS.ProcessEnv): string[] {
  const roots = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(
    (root): root is string => typeof root === "string" && root !== "",
  );
  return roots.flatMap((root) => [
    path.win32.join(root, "Google", "Chrome", "Application", "chrome.exe"),
    path.win32.join(root, "Microsoft", "Edge", "Application", "msedge.exe"),
  ]);
}

/** Emplacements de l'exécutable dans une révision téléchargée de Chromium. */
function downloadedChromium(platform: NodeJS.Platform): string[] {
  switch (platform) {
    case "darwin":
      return [
        "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      ];
    case "win32":
      return ["chrome-win64/chrome.exe", "chrome-win/chrome.exe"];
    default:
      return ["chrome-linux64/chrome", "chrome-linux/chrome"];
  }
}

/**
 * Cherche un navigateur utilisable, sans rien lancer : exécutable configuré (s'il est invalide,
 * aucun repli : la configuration est explicite), puis Chrome ou Edge aux chemins connus de l'OS,
 * puis le Chromium déjà téléchargé dans le dossier des navigateurs du bridge.
 */
export class FsBrowserLocator implements BrowserLocator {
  private readonly env: NodeJS.ProcessEnv;
  private readonly platform: NodeJS.Platform;
  private readonly fs: LocatorFs;

  constructor(private readonly options: FsBrowserLocatorOptions) {
    this.env = options.env ?? process.env;
    this.platform = options.platform ?? process.platform;
    this.fs = options.fs ?? nodeLocatorFs;
  }

  locate(): string | null {
    const configured = this.env[BROWSER_EXECUTABLE_ENV]?.trim();
    if (configured) {
      const absolute = path.isAbsolute(configured) || path.win32.isAbsolute(configured);
      return absolute && this.fs.isFile(configured) ? configured : null;
    }
    for (const candidate of this.systemBrowsers()) {
      if (this.fs.isFile(candidate)) return candidate;
    }
    return this.downloaded();
  }

  private systemBrowsers(): string[] {
    switch (this.platform) {
      case "darwin":
        return MAC_BROWSERS;
      case "win32":
        return windowsBrowsers(this.env);
      default:
        return LINUX_BROWSERS;
    }
  }

  /** Révision la plus récente de Chromium (`chromium-<révision>`) dont l'exécutable existe. */
  private downloaded(): string | null {
    const { browsersDir } = this.options;
    const revisions = this.fs
      .directories(browsersDir)
      .map((name) => /^chromium-(\d+)$/.exec(name))
      .filter((match): match is RegExpExecArray => match !== null)
      .sort((a, b) => Number(b[1]) - Number(a[1]));
    const join = this.platform === "win32" ? path.win32.join : path.posix.join;
    for (const [name] of revisions) {
      for (const relative of downloadedChromium(this.platform)) {
        const candidate = join(browsersDir, name, ...relative.split("/"));
        if (this.fs.isFile(candidate)) return candidate;
      }
    }
    return null;
  }
}
