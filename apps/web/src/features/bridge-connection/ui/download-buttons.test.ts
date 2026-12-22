import { describe, expect, it } from "vitest";
import { desktopDownloadGroups } from "./download-screen-view";

const URLS = {
  "mac-arm64": "https://example.test/mac-arm64.dmg",
  "mac-x64": "https://example.test/mac-x64.dmg",
  windows: "https://example.test/setup.exe",
  linux: "https://example.test/linux.AppImage",
} as const;

describe("desktopDownloadGroups (#201, #377)", () => {
  it("propose Windows, macOS (puces Apple et Intel) et Linux, avec la dernière version", () => {
    expect(desktopDownloadGroups(URLS)).toEqual([
      { name: "Windows", buttons: [{ label: "Télécharger pour Windows", href: URLS.windows }] },
      {
        name: "macOS",
        buttons: [
          { label: "Télécharger pour Mac (puce Apple)", href: URLS["mac-arm64"] },
          { label: "Télécharger pour Mac (puce Intel)", href: URLS["mac-x64"] },
        ],
      },
      { name: "Linux", buttons: [{ label: "Télécharger pour Linux", href: URLS.linux }] },
    ]);
  });
});
