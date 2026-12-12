import { describe, expect, it } from "vitest";
import { desktopDownloadButtons } from "./download-screen-view";

const URLS = {
  "mac-arm64": "https://example.test/mac-arm64.dmg",
  "mac-x64": "https://example.test/mac-x64.dmg",
  windows: "https://example.test/setup.exe",
  linux: "https://example.test/linux.AppImage",
} as const;

describe("desktopDownloadButtons (#201)", () => {
  it("propose Mac (puce Apple), Mac (puce Intel) et Windows, avec le lien de la dernière version", () => {
    expect(desktopDownloadButtons(URLS)).toEqual([
      { label: "Télécharger pour Mac (puce Apple)", href: URLS["mac-arm64"] },
      { label: "Télécharger pour Mac (puce Intel)", href: URLS["mac-x64"] },
      { label: "Télécharger pour Windows", href: URLS.windows },
    ]);
  });
});
