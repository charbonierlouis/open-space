import { describe, expect, it } from "vitest";
import type { DesktopSystem } from "../../domain/desktop-download";
import { getDesktopDownload } from "./desktop-download-handler";

const request = (query: string) =>
  new Request(`https://open-space.test/api/desktop/download${query}`);

function resolver() {
  const asked: DesktopSystem[] = [];
  return {
    asked,
    resolve: {
      execute: async (system: DesktopSystem) => {
        asked.push(system);
        return `https://dl.test/${system}`;
      },
    },
  };
}

describe("GET /api/desktop/download", () => {
  it("redirige (302) vers l'installeur du système demandé", async () => {
    const { resolve, asked } = resolver();
    const response = await getDesktopDownload(request("?os=mac-x64"), resolve);
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe("https://dl.test/mac-x64");
    expect(asked).toEqual(["mac-x64"]);
  });

  it.each(["", "?os=", "?os=beos", "?os=MAC-ARM64", "?os=../x", "?other=windows"])(
    "refuse un système hors de la liste fermée (%s) sans rien résoudre",
    async (query) => {
      const { resolve, asked } = resolver();
      const response = await getDesktopDownload(request(query), resolve);
      expect(response.status).toBe(400);
      expect(response.headers.get("Location")).toBeNull();
      expect(asked).toEqual([]);
    },
  );

  it("ne met pas la redirection en cache partagé", async () => {
    const { resolve } = resolver();
    const response = await getDesktopDownload(request("?os=linux"), resolve);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
