import { describe, expect, it } from "vitest";
import { FsBrowserLocator, type LocatorFs } from "./fs-browser-locator";

/** Disque simulé : fichiers exécutables et dossiers (chemins POSIX). */
function fakeFs(files: string[], dirs: Record<string, string[]> = {}): LocatorFs {
  return {
    isFile: (path) => files.includes(path),
    directories: (path) => dirs[path] ?? [],
  };
}

const BROWSERS = "/home/u/.open-space/browsers";
const locator = (
  fs: LocatorFs,
  over: { env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform } = {},
) =>
  new FsBrowserLocator({
    fs,
    browsersDir: BROWSERS,
    env: over.env ?? {},
    platform: over.platform ?? "linux",
  });

describe("FsBrowserLocator", () => {
  it("renvoie null quand aucun navigateur n'est trouvé", () => {
    expect(locator(fakeFs([])).locate()).toBeNull();
  });

  it("OPEN_SPACE_BROWSER_EXECUTABLE l'emporte quand il désigne un fichier", () => {
    const fs = fakeFs(["/opt/pw/chromium", "/usr/bin/google-chrome"]);
    expect(
      locator(fs, { env: { OPEN_SPACE_BROWSER_EXECUTABLE: "/opt/pw/chromium" } }).locate(),
    ).toBe("/opt/pw/chromium");
  });

  it("une variable qui désigne un fichier absent ou un chemin relatif : aucun navigateur (pas de repli silencieux)", () => {
    const fs = fakeFs(["/usr/bin/google-chrome"]);
    expect(locator(fs, { env: { OPEN_SPACE_BROWSER_EXECUTABLE: "/absent" } }).locate()).toBeNull();
    expect(locator(fs, { env: { OPEN_SPACE_BROWSER_EXECUTABLE: "chrome" } }).locate()).toBeNull();
  });

  it("une variable vide équivaut à une variable absente", () => {
    const fs = fakeFs(["/usr/bin/google-chrome"]);
    expect(locator(fs, { env: { OPEN_SPACE_BROWSER_EXECUTABLE: "  " } }).locate()).toBe(
      "/usr/bin/google-chrome",
    );
  });

  it.each([
    ["linux", "/usr/bin/google-chrome-stable"],
    ["linux", "/usr/bin/microsoft-edge"],
    ["linux", "/usr/bin/chromium"],
    ["darwin", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
    ["darwin", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
  ] as const)("trouve Chrome ou Edge installé (%s : %s)", (platform, path) => {
    expect(locator(fakeFs([path]), { platform }).locate()).toBe(path);
  });

  it("Windows : chemins sous Program Files et AppData locales", () => {
    const env = {
      ProgramFiles: "C:\\Program Files",
      "ProgramFiles(x86)": "C:\\Program Files (x86)",
      LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local",
    };
    const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    expect(locator(fakeFs([edge]), { platform: "win32", env }).locate()).toBe(edge);
    const chrome = "C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe";
    expect(locator(fakeFs([chrome]), { platform: "win32", env }).locate()).toBe(chrome);
  });

  it("à défaut, prend le Chromium déjà téléchargé (révision la plus récente)", () => {
    const fs = fakeFs(
      [
        `${BROWSERS}/chromium-1100/chrome-linux/chrome`,
        `${BROWSERS}/chromium-1243/chrome-linux64/chrome`,
      ],
      {
        [BROWSERS]: [
          "chromium-1100",
          "chromium-1243",
          "ffmpeg-1011",
          "chromium_headless_shell-1243",
        ],
      },
    );
    expect(locator(fs).locate()).toBe(`${BROWSERS}/chromium-1243/chrome-linux64/chrome`);
  });

  it("Chrome installé passe avant le Chromium téléchargé", () => {
    const fs = fakeFs(
      ["/usr/bin/google-chrome", `${BROWSERS}/chromium-1243/chrome-linux64/chrome`],
      {
        [BROWSERS]: ["chromium-1243"],
      },
    );
    expect(locator(fs).locate()).toBe("/usr/bin/google-chrome");
  });

  it("ignore un dossier de révision sans exécutable (téléchargement interrompu)", () => {
    const fs = fakeFs([], { [BROWSERS]: ["chromium-1243"] });
    expect(locator(fs).locate()).toBeNull();
  });

  it("macOS : Chromium téléchargé dans le dossier des navigateurs", () => {
    const path = `${BROWSERS}/chromium-1243/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
    expect(
      locator(fakeFs([path], { [BROWSERS]: ["chromium-1243"] }), { platform: "darwin" }).locate(),
    ).toBe(path);
  });
});
