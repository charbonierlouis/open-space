import { describe, expect, it } from "vitest";
import type { ClaudeConnector } from "@open-space/shared/domain";
import {
  autoAllowedServers,
  connectorTrustTarget,
  normalizeMcpServerName,
} from "./connector-trust";

const user = (name: string, autoAllowed?: boolean): ClaudeConnector => ({
  name,
  scope: "user",
  removable: true,
  transport: "http",
  status: "connected",
  ...(autoAllowed !== undefined && { autoAllowed }),
});
const claudeAi = (name: string, autoAllowed?: boolean): ClaudeConnector => ({
  name,
  scope: "claudeai",
  removable: false,
  transport: "claudeai",
  status: "connected",
  ...(autoAllowed !== undefined && { autoAllowed }),
});
const managed: ClaudeConnector = {
  name: "wiki",
  scope: "managed",
  removable: false,
  transport: "http",
  status: "connected",
  autoAllowed: true,
};

describe("normalizeMcpServerName (règle de Claude Code, #298)", () => {
  it("remplace chaque caractère hors [A-Za-z0-9_-] par _", () => {
    expect(normalizeMcpServerName("my server.v2")).toBe("my_server_v2");
    expect(normalizeMcpServerName("slack")).toBe("slack");
  });

  it("un connecteur claude.ai fusionne les _ consécutifs et retire ceux des extrémités", () => {
    expect(normalizeMcpServerName("claude.ai Figma")).toBe("claude_ai_Figma");
    expect(normalizeMcpServerName("claude.ai Google  Drive!")).toBe("claude_ai_Google_Drive");
  });
});

describe("autoAllowedServers", () => {
  it("rend les serveurs normalisés des connecteurs autorisés automatiquement, jamais un connecteur géré", () => {
    const servers = autoAllowedServers([
      user("slack", true),
      user("notion", false),
      user("docs"),
      claudeAi("claude.ai Figma", true),
      managed,
    ]);
    expect([...servers].sort()).toEqual(["claude_ai_Figma", "slack"]);
  });

  it("vide pour une liste absente", () => {
    expect(autoAllowedServers(null).size).toBe(0);
  });
});

describe("connectorTrustTarget : le connecteur que « Toujours autoriser ce connecteur » ouvrirait", () => {
  it("le nom du connecteur du serveur, tel que `connector.trust` l'attend", () => {
    expect(connectorTrustTarget([user("slack")], "slack")).toBe("slack");
    expect(connectorTrustTarget([claudeAi("claude.ai Figma")], "claude_ai_Figma")).toBe(
      "claude.ai Figma",
    );
  });

  it("rien si la liste manque, si le connecteur est inconnu, géré ou déjà autorisé", () => {
    expect(connectorTrustTarget(null, "slack")).toBeNull();
    expect(connectorTrustTarget([user("slack")], "notion")).toBeNull();
    expect(connectorTrustTarget([managed], "wiki")).toBeNull();
    expect(connectorTrustTarget([user("slack", true)], "slack")).toBeNull();
  });

  it("rien si deux connecteurs partagent le même nom normalisé (ambigu : le bridge refuserait)", () => {
    expect(connectorTrustTarget([user("my.srv"), user("my srv")], "my_srv")).toBeNull();
  });
});
