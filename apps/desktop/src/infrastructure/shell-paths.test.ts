import path from "node:path";
import { describe, expect, it } from "vitest";
import { shellPaths } from "./shell-paths";

describe("shellPaths : fichiers de la coque, en développement et empaquetée (#81)", () => {
  it("en développement, à côté du dossier dist du paquet", () => {
    const dist = path.join("/repo", "apps", "desktop", "dist");
    expect(shellPaths(dist)).toEqual({
      hostPath: path.join(dist, "bridge-host.js"),
      consentPreloadPath: path.join(dist, "consent-preload.cjs"),
      consentHtmlPath: path.join("/repo", "apps", "desktop", "assets", "consent", "consent.html"),
      assetsDir: path.join("/repo", "apps", "desktop", "assets"),
    });
  });

  it("empaquetée, dans l'archive asar : dist et assets restent voisins", () => {
    const asar = path.join("/opt", "Open Space", "resources", "app.asar");
    const paths = shellPaths(path.join(asar, "dist"));
    expect(paths.hostPath).toBe(path.join(asar, "dist", "bridge-host.js"));
    expect(paths.consentPreloadPath).toBe(path.join(asar, "dist", "consent-preload.cjs"));
    expect(paths.consentHtmlPath).toBe(path.join(asar, "assets", "consent", "consent.html"));
    expect(paths.assetsDir).toBe(path.join(asar, "assets"));
  });
});
