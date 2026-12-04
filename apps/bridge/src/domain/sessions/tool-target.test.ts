import { describe, expect, it } from "vitest";
import { shortenSummary, summarizeToolInput } from "./tool-target";

describe("summarizeToolInput", () => {
  it("renvoie vide pour une entrée non objet", () => {
    expect(summarizeToolInput(null)).toBe("");
    expect(summarizeToolInput("x")).toBe("");
  });

  it("prend le premier champ saillant non vide, dans l'ordre de priorité", () => {
    expect(summarizeToolInput({ command: "ls", file_path: "a.ts" })).toBe("a.ts");
    expect(summarizeToolInput({ file_path: "", command: "ls" })).toBe("ls");
    expect(summarizeToolInput({ url: "https://x" })).toBe("https://x");
    expect(summarizeToolInput({ autre: 1 })).toBe("");
  });

  it("condense les blancs et tronque à 120 caractères", () => {
    expect(summarizeToolInput({ command: "a \n  b" })).toBe("a b");
    expect(summarizeToolInput({ command: "x".repeat(200) })).toBe(`${"x".repeat(120)}…`);
  });
});

describe("shortenSummary", () => {
  it("ne tronque pas un texte court", () => {
    expect(shortenSummary("  ok ")).toBe("ok");
  });
});

describe("summarizeToolInput : outils du navigateur (S8)", () => {
  it("l'URL passe par l'URL affichable : ni identifiants, ni secret, ni fragment", () => {
    expect(
      summarizeToolInput(
        { url: "https://u:pw@example.com/p?token=abc&q=1#frag" },
        "mcp__open_space_browser__navigate",
      ),
    ).toBe("https://example.com/p?token=•••&q=1");
  });

  it("les autres outils gardent l'URL telle quelle", () => {
    expect(summarizeToolInput({ url: "https://x" }, "WebFetch")).toBe("https://x");
  });
});
