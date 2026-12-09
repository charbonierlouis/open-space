import { describe, expect, it } from "vitest";
import { DESKTOP_DOWNLOAD_URLS, DESKTOP_RELEASES } from "./desktop-downloads.config";

const BASE = "https://github.com/charbonierlouis/open-space/releases/latest/download";

describe("DESKTOP_DOWNLOAD_URLS : liens statiques vers la dernière Release", () => {
  // Noms fixés par `apps/desktop/electron-builder.config.mjs` (test de cohérence côté desktop).
  it("pointe vers les installeurs aux noms fixes, sans version", () => {
    expect(DESKTOP_DOWNLOAD_URLS).toEqual({
      "mac-arm64": `${BASE}/Open-Space-mac-arm64.dmg`,
      "mac-x64": `${BASE}/Open-Space-mac-x64.dmg`,
      windows: `${BASE}/Open-Space-Setup.exe`,
      linux: `${BASE}/Open-Space-linux-x86_64.AppImage`,
    });
  });

  it("garde le dépôt et la page de la dernière Release dans la configuration", () => {
    expect(DESKTOP_RELEASES.repository).toBe("charbonierlouis/open-space");
    expect(DESKTOP_RELEASES.latestPageUrl).toBe(
      "https://github.com/charbonierlouis/open-space/releases/latest",
    );
  });
});
