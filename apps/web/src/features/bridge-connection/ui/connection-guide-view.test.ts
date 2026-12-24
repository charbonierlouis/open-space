import { describe, expect, it } from "vitest";
import { COPY_MESSAGES, copyToClipboard } from "./connection-guide-view";

describe("copyToClipboard", () => {
  it("copié quand le presse-papiers accepte", async () => {
    let written = "";
    const outcome = await copyToClipboard("cmd", async (t) => {
      written = t;
    });
    expect(outcome).toBe("copied");
    expect(written).toBe("cmd");
  });

  it("repli manuel quand l'écriture échoue", async () => {
    expect(
      await copyToClipboard("cmd", async () => {
        throw new Error("refusé");
      }),
    ).toBe("manual");
  });

  it("repli manuel quand l'API est absente ou lève de façon synchrone", async () => {
    expect(await copyToClipboard("cmd", undefined)).toBe("manual");
    expect(
      await copyToClipboard("cmd", () => {
        throw new Error("sync");
      }),
    ).toBe("manual");
  });

  it("messages", () => {
    expect(COPY_MESSAGES).toEqual({
      copied: "Copié",
      manual: "Sélectionné : copiez avec Ctrl/Cmd+C",
    });
  });
});
