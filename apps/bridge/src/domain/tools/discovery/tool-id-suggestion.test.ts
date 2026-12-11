import { describe, expect, it } from "vitest";
import { BROWSER_TOOL_ID, MAX_TOOL_ID_LENGTH, TOOL_ID_PATTERN } from "@open-space/shared/domain";
import { suggestToolId } from "./tool-id-suggestion";

const none: ReadonlySet<string> = new Set();

describe("suggestToolId — identifiant suggéré (slug)", () => {
  it.each([
    ["GitHub", "github"],
    ["Mon serveur", "mon-serveur"],
    ["claude.ai Slack", "claude-ai-slack"],
    ["fs_local", "fs-local"],
    ["Café Éléphant", "cafe-elephant"],
    ["  --x--  ", "x"],
    ["a///b", "a-b"],
  ])("« %s » devient « %s »", (name, id) => {
    expect(suggestToolId(name, none)).toBe(id);
  });

  it("un nom sans lettre ni chiffre donne un identifiant par défaut valide", () => {
    const id = suggestToolId("***", none);
    expect(TOOL_ID_PATTERN.test(id)).toBe(true);
  });

  it("n'est jamais « browser » (réservé au navigateur)", () => {
    const id = suggestToolId("Browser", none);
    expect(id).not.toBe(BROWSER_TOOL_ID);
    expect(TOOL_ID_PATTERN.test(id)).toBe(true);
  });

  it("est tronqué à la longueur maximale, sans tiret final", () => {
    const id = suggestToolId(`${"a".repeat(39)} b ${"c".repeat(20)}`, none);
    expect(id.length).toBeLessThanOrEqual(MAX_TOOL_ID_LENGTH);
    expect(id.endsWith("-")).toBe(false);
    expect(TOOL_ID_PATTERN.test(id)).toBe(true);
  });

  it("évite les identifiants déjà pris, y compris à la longueur maximale", () => {
    const taken = new Set(["github", "github-2"]);
    expect(suggestToolId("GitHub", taken)).toBe("github-3");
    const long = "a".repeat(MAX_TOOL_ID_LENGTH);
    const id = suggestToolId(long, new Set([long]));
    expect(id).not.toBe(long);
    expect(id.length).toBeLessThanOrEqual(MAX_TOOL_ID_LENGTH);
    expect(TOOL_ID_PATTERN.test(id)).toBe(true);
  });
});
