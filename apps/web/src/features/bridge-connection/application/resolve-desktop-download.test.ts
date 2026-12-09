import { describe, expect, it } from "vitest";
import type { ReleaseAsset } from "../domain/desktop-download";
import { ChooseDesktopDownload, ResolveDesktopDownload } from "./resolve-desktop-download";
import type { LatestReleaseSource, PlatformProbe } from "./ports";

const FALLBACK = "https://example.test/releases/latest";
const PATTERNS = {
  "mac-arm64": /-mac-arm64\.dmg$/,
  "mac-x64": /-mac-x64\.dmg$/,
  windows: /-Setup-.*\.exe$/,
  linux: /\.AppImage$/,
} as const;

const ASSETS: ReleaseAsset[] = [
  { name: "Open-Space-1.2.0-mac-arm64.dmg", url: "https://dl/arm.dmg" },
  { name: "Open-Space-1.2.0-mac-x64.dmg", url: "https://dl/x64.dmg" },
  { name: "Open-Space-Setup-1.2.0.exe", url: "https://dl/setup.exe" },
];

const source = (assets: () => Promise<readonly ReleaseAsset[]>): LatestReleaseSource => ({
  assets,
});

describe("ResolveDesktopDownload : où envoyer le téléchargement", () => {
  it("renvoie l'adresse de l'installeur du système demandé", async () => {
    const resolve = new ResolveDesktopDownload(
      source(async () => ASSETS),
      PATTERNS,
      FALLBACK,
    );
    await expect(resolve.execute("mac-x64")).resolves.toBe("https://dl/x64.dmg");
    await expect(resolve.execute("windows")).resolves.toBe("https://dl/setup.exe");
  });

  it("se replie sur la page de la dernière Release quand l'installeur manque", async () => {
    const resolve = new ResolveDesktopDownload(
      source(async () => ASSETS),
      PATTERNS,
      FALLBACK,
    );
    await expect(resolve.execute("linux")).resolves.toBe(FALLBACK);
  });

  it("se replie sur la page de la dernière Release quand la source échoue", async () => {
    const resolve = new ResolveDesktopDownload(
      source(async () => {
        throw new Error("GitHub indisponible");
      }),
      PATTERNS,
      FALLBACK,
    );
    await expect(resolve.execute("mac-arm64")).resolves.toBe(FALLBACK);
  });
});

const probe = (read: () => Promise<{ userAgent: string; architecture?: string | null }>) =>
  ({ read }) satisfies PlatformProbe;

describe("ChooseDesktopDownload : l'offre adaptée au navigateur", () => {
  it("propose le téléchargement du système détecté", async () => {
    const choose = new ChooseDesktopDownload(
      probe(async () => ({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })),
    );
    await expect(choose.execute()).resolves.toMatchObject({
      kind: "download",
      primary: "windows",
    });
  });

  it("tient compte de l'architecture lue par le navigateur", async () => {
    const choose = new ChooseDesktopDownload(
      probe(async () => ({ userAgent: "Mozilla/5.0 (Macintosh)", architecture: "x86" })),
    );
    await expect(choose.execute()).resolves.toMatchObject({ primary: "mac-x64" });
  });

  it("laisse choisir quand le navigateur ne répond pas", async () => {
    const choose = new ChooseDesktopDownload(
      probe(async () => {
        throw new Error("indisponible");
      }),
    );
    await expect(choose.execute()).resolves.toMatchObject({ kind: "choose" });
  });
});
