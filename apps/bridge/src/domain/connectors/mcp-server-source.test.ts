import { describe, expect, it } from "vitest";
import { classifyMcpServerSource, isConnectorSource } from "./mcp-server-source";

describe("classifyMcpServerSource : la confiance se décide sur `source`, jamais sur le nom", () => {
  it("serveurs internes et plugins", () => {
    expect(classifyMcpServerSource("sdk")).toBe("sdk");
    expect(classifyMcpServerSource("plugin")).toBe("plugin");
  });

  it("connecteurs : user, claudeai, managed et enterprise (→ managed)", () => {
    expect(classifyMcpServerSource("user")).toBe("user");
    expect(classifyMcpServerSource("claudeai")).toBe("claudeai");
    expect(classifyMcpServerSource("managed")).toBe("managed");
    expect(classifyMcpServerSource("enterprise")).toBe("managed");
  });

  it("project, local, dynamic, agent, inconnu et absent sont refusés", () => {
    for (const source of ["project", "local", "dynamic", "agent", "autre", "", "USER", undefined]) {
      expect(classifyMcpServerSource(source)).toBe("refused");
    }
  });
});

describe("isConnectorSource", () => {
  it("vrai pour les trois portées de connecteur seulement", () => {
    expect(["user", "claudeai", "managed", "enterprise"].every(isConnectorSource)).toBe(true);
    expect(
      ["sdk", "plugin", "project", "local", "dynamic", "agent", "x", undefined].some(
        isConnectorSource,
      ),
    ).toBe(false);
  });
});
