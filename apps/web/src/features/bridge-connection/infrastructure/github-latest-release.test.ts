import { describe, expect, it } from "vitest";
import { selectAsset } from "../domain/desktop-download";
import { DESKTOP_RELEASES } from "./desktop-downloads.config";
import { GithubLatestRelease } from "./github-latest-release";

const RELEASE = {
  tag_name: "desktop-v1.2.0",
  assets: [
    { name: "Open-Space-1.2.0-mac-arm64.dmg", browser_download_url: "https://dl/arm.dmg" },
    { name: "latest-mac.yml", browser_download_url: "https://dl/latest-mac.yml" },
    { id: 7, name: "sans-adresse" },
    { name: 42, browser_download_url: "https://dl/x" },
  ],
};

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, ...init });

describe("GithubLatestRelease : fichiers de la dernière Release", () => {
  it("interroge l'API publique sans jeton, avec un délai court", async () => {
    let seen: { url: string; init: RequestInit | undefined } | null = null;
    const release = new GithubLatestRelease(async (url, init) => {
      seen = { url: String(url), init };
      return json(RELEASE);
    }, DESKTOP_RELEASES.apiUrl);
    await release.assets();
    expect(seen).not.toBeNull();
    const call = seen as unknown as { url: string; init: RequestInit };
    expect(call.url).toBe(
      "https://api.github.com/repos/charbonierlouis/open-space/releases/latest",
    );
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.stringify(call.init.headers ?? {})).not.toMatch(/authorization/i);
  });

  it("ne garde que les fichiers bien formés (nom et adresse)", async () => {
    const release = new GithubLatestRelease(async () => json(RELEASE), "https://api.test");
    await expect(release.assets()).resolves.toEqual([
      { name: "Open-Space-1.2.0-mac-arm64.dmg", url: "https://dl/arm.dmg" },
      { name: "latest-mac.yml", url: "https://dl/latest-mac.yml" },
    ]);
  });

  it("échoue quand GitHub répond une erreur (limite d'appels, 404…)", async () => {
    const release = new GithubLatestRelease(
      async () => json({ message: "rate limit" }, { status: 403 }),
      "https://api.test",
    );
    await expect(release.assets()).rejects.toThrow();
  });

  it("échoue quand la réponse n'est pas une Release", async () => {
    const release = new GithubLatestRelease(async () => json({ hello: 1 }), "https://api.test");
    await expect(release.assets()).rejects.toThrow();
  });

  it("échoue quand le réseau échoue", async () => {
    const release = new GithubLatestRelease(async () => {
      throw new TypeError("fetch failed");
    }, "https://api.test");
    await expect(release.assets()).rejects.toThrow();
  });
});

describe("DESKTOP_RELEASES : motifs des installeurs de #81", () => {
  // Noms produits par `apps/desktop/electron-builder.config.mjs`, avec leurs fichiers annexes.
  const NAMES = [
    "Open-Space-1.2.0-mac-arm64.dmg",
    "Open-Space-1.2.0-mac-arm64.dmg.blockmap",
    "Open-Space-1.2.0-mac-arm64.zip",
    "Open-Space-1.2.0-mac-x64.dmg",
    "Open-Space-1.2.0-mac-x64.zip",
    "Open-Space-Setup-1.2.0.exe",
    "Open-Space-Setup-1.2.0.exe.blockmap",
    "Open-Space-1.2.0-linux-x64.AppImage",
    "latest.yml",
    "latest-mac.yml",
    "latest-linux.yml",
  ].map((name) => ({ name, url: `https://dl/${name}` }));

  it.each([
    ["mac-arm64", "Open-Space-1.2.0-mac-arm64.dmg"],
    ["mac-x64", "Open-Space-1.2.0-mac-x64.dmg"],
    ["windows", "Open-Space-Setup-1.2.0.exe"],
    ["linux", "Open-Space-1.2.0-linux-x64.AppImage"],
  ] as const)("choisit l'installeur %s", (system, expected) => {
    expect(selectAsset(NAMES, DESKTOP_RELEASES.patterns[system])?.name).toBe(expected);
  });

  it("se replie sur la page de la dernière Release du dépôt", () => {
    expect(DESKTOP_RELEASES.fallbackUrl).toBe(
      "https://github.com/charbonierlouis/open-space/releases/latest",
    );
  });
});
