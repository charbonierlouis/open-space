import { describe, expect, it } from "vitest";
import { BrowserPlatformProbe } from "./browser-platform";

describe("BrowserPlatformProbe : ce que le navigateur dit de son système", () => {
  it("lit le user agent et l'écran tactile", async () => {
    const probe = new BrowserPlatformProbe(() => ({ userAgent: "UA", maxTouchPoints: 5 }));
    await expect(probe.read()).resolves.toEqual({
      userAgent: "UA",
      maxTouchPoints: 5,
      architecture: null,
    });
  });

  it("demande l'architecture à userAgentData quand il existe", async () => {
    const probe = new BrowserPlatformProbe(() => ({
      userAgent: "UA",
      userAgentData: {
        getHighEntropyValues: async (hints: string[]) => {
          expect(hints).toEqual(["architecture"]);
          return { architecture: "x86" };
        },
      },
    }));
    await expect(probe.read()).resolves.toMatchObject({ architecture: "x86" });
  });

  it("ignore l'architecture quand la demande est refusée", async () => {
    const probe = new BrowserPlatformProbe(() => ({
      userAgent: "UA",
      userAgentData: {
        getHighEntropyValues: async () => {
          throw new Error("refusé");
        },
      },
    }));
    await expect(probe.read()).resolves.toMatchObject({ userAgent: "UA", architecture: null });
  });
});
