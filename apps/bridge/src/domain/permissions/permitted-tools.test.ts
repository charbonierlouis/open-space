import { CAPABILITY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { OPERATING_TOOLS, operatingTools, permittedTools } from "./permitted-tools";

describe("permittedTools : outils intégrés permis (#69)", () => {
  it("réunit les outils auto-approuvés et ceux que l'agent peut demander, sans doublon", () => {
    expect(permittedTools(["Read"], ["Bash", "Read"], "ask_always")).toEqual(["Read", "Bash"]);
  });

  it("ajoute la lecture seule en auto_read_only, jamais en ask_always", () => {
    expect(permittedTools([], [], "auto_read_only")).toEqual([...CAPABILITY_TOOLS.read]);
    expect(permittedTools([], [], "ask_always")).toEqual([]);
  });

  it("une liste vide ne permet rien d'autre que les outils auto-approuvés", () => {
    expect(permittedTools(["Grep"], [], "ask_always")).toEqual(["Grep"]);
  });
});

describe("operatingTools : outils de fonctionnement choisis par le bridge (#69)", () => {
  it("ToolSearch et TodoWrite toujours ; rien d'autre sans connecteur ni plugin", () => {
    expect(operatingTools({ connector: false, plugin: false })).toEqual([
      "ToolSearch",
      "TodoWrite",
    ]);
  });

  it("les ressources MCP avec un connecteur chargé", () => {
    expect(operatingTools({ connector: true, plugin: false })).toEqual([
      "ToolSearch",
      "TodoWrite",
      "ListMcpResourcesTool",
      "ReadMcpResourceTool",
    ]);
  });

  it("Skill avec un plugin chargé", () => {
    expect(operatingTools({ connector: false, plugin: true })).toEqual([
      "ToolSearch",
      "TodoWrite",
      "Skill",
    ]);
  });

  it("aucun outil de fonctionnement n'appartient à une capacité", () => {
    const capabilityTools: readonly string[] = Object.values(CAPABILITY_TOOLS).flat();
    expect(OPERATING_TOOLS.filter((t) => capabilityTools.includes(t))).toEqual([]);
  });
});
