import { describe, expect, it } from "vitest";
import { browserToolName, parseBrowserToolInput, parseBrowserToolName } from "./tool-input";

describe("parseBrowserToolInput (entrée non fiable de l'agent)", () => {
  it("navigate : url non vide", () => {
    expect(parseBrowserToolInput("navigate", { url: "https://example.com" })).toEqual({
      ok: true,
      call: { tool: "navigate", url: "https://example.com" },
    });
    for (const input of [{}, { url: "" }, { url: 3 }, null, "x", [], { url: "x".repeat(5_000) }]) {
      expect(parseBrowserToolInput("navigate", input).ok).toBe(false);
    }
  });

  it("click : référence du snapshot, description facultative et bornée", () => {
    expect(parseBrowserToolInput("click", { ref: "e12", element: "Bouton Envoyer" })).toEqual({
      ok: true,
      call: { tool: "click", ref: "e12", element: "Bouton Envoyer" },
    });
    expect(parseBrowserToolInput("click", { ref: "f1e3" })).toEqual({
      ok: true,
      call: { tool: "click", ref: "f1e3" },
    });
    const long = parseBrowserToolInput("click", { ref: "e1", element: "x".repeat(500) });
    expect(long.ok && long.call.tool === "click" && long.call.element?.length).toBe(200);
  });

  it.each([
    {},
    { ref: "" },
    { ref: 3 },
    { ref: "e1 e2" },
    { ref: "e1;rm" },
    { ref: "x".repeat(40) },
  ])("click : refuse la référence %j", (input) => {
    expect(parseBrowserToolInput("click", input).ok).toBe(false);
  });

  it("type : référence, texte (peut être vide), submit facultatif (faux par défaut)", () => {
    expect(parseBrowserToolInput("type", { ref: "e3", text: "bonjour" })).toEqual({
      ok: true,
      call: { tool: "type", ref: "e3", text: "bonjour", submit: false },
    });
    expect(
      parseBrowserToolInput("type", { ref: "e3", text: "", submit: true, element: "Champ" }),
    ).toEqual({
      ok: true,
      call: { tool: "type", ref: "e3", text: "", submit: true, element: "Champ" },
    });
  });

  it.each([
    { ref: "e3" },
    { ref: "e3", text: 5 },
    { ref: "e3", text: "a", submit: "oui" },
    { text: "a" },
    { ref: "e3", text: "x".repeat(10_001) },
  ])("type : refuse %j", (input) => {
    expect(parseBrowserToolInput("type", input).ok).toBe(false);
  });

  it("snapshot et screenshot : aucune entrée requise, champs superflus ignorés", () => {
    expect(parseBrowserToolInput("snapshot", undefined)).toEqual({
      ok: true,
      call: { tool: "snapshot" },
    });
    expect(parseBrowserToolInput("screenshot", { x: 1 })).toEqual({
      ok: true,
      call: { tool: "screenshot" },
    });
  });

  it("un message de refus ne reprend pas la valeur reçue", () => {
    const result = parseBrowserToolInput("navigate", { url: 42, secret: "S3CR3T" });
    expect(result.ok ? "" : result.message).not.toContain("S3CR3T");
  });
});

describe("noms complets des outils", () => {
  it("compose et relit mcp__open_space_browser__<outil>", () => {
    expect(browserToolName("click")).toBe("mcp__open_space_browser__click");
    expect(parseBrowserToolName("mcp__open_space_browser__screenshot")).toBe("screenshot");
  });

  it.each([
    "mcp__open_space_browser__eval",
    "mcp__open_space_browser__",
    "mcp__open_space__click",
    "mcp__github__click",
    "click",
    "mcp__open_space_browser__click__x",
  ])("ne reconnaît pas %s", (name) => {
    expect(parseBrowserToolName(name)).toBeUndefined();
  });
});
