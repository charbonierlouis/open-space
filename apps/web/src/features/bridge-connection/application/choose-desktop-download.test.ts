import { describe, expect, it } from "vitest";
import { ChooseDesktopDownload } from "./choose-desktop-download";
import type { PlatformProbe } from "./ports";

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
