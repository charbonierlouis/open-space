import { describe, expect, it } from "vitest";
import { SessionMcpServers, type LoadedMcpServer } from "./session-mcp-servers";

const server = (over: Partial<LoadedMcpServer> = {}): LoadedMcpServer => ({
  name: "figma",
  source: "user",
  readOnlyTools: [],
  ...over,
});

describe("SessionMcpServers : ce que la session a réellement chargé (D2)", () => {
  it("un connecteur user, claude.ai ou géré est admis sous son nom normalisé", () => {
    const servers = new SessionMcpServers();
    servers.report([
      server(),
      server({ name: "claude.ai Figma", source: "claudeai" }),
      server({ name: "compta", source: "enterprise" }),
    ]);
    expect(servers.connectorNames()).toEqual(["figma", "claude_ai_Figma", "compta"]);
    expect(servers.refusedNames()).toEqual([]);
  });

  it("une source non admise (project, local, dynamic, agent, inconnue) est refusée", () => {
    const servers = new SessionMcpServers();
    servers.report(
      ["project", "local", "dynamic", "agent", "autre", undefined].map((source, index) =>
        server({ name: `s${index}`, source }),
      ),
    );
    expect(servers.connectorNames()).toEqual([]);
    expect(servers.refusedNames()).toEqual(["s0", "s1", "s2", "s3", "s4", "s5"]);
  });

  it("les serveurs sdk et plugin ne sont ni connecteurs ni refusés", () => {
    const servers = new SessionMcpServers();
    servers.report([
      server({ name: "open_space_browser", source: "sdk" }),
      server({ name: "plugin:acme:x", source: "plugin" }),
    ]);
    expect(servers.connectorNames()).toEqual([]);
    expect(servers.refusedNames()).toEqual([]);
  });

  it("un serveur de nom réservé qui n'est pas sdk est refusé, même en source user", () => {
    const servers = new SessionMcpServers();
    servers.report([
      server({ name: "open_space_browser", source: "user" }),
      server({ name: "open space", source: "claudeai" }),
    ]);
    expect(servers.connectorNames()).toEqual([]);
    expect(servers.refusedNames()).toEqual(["open_space_browser", "open_space"]);
  });

  it("deux serveurs au même nom normalisé dont un refusé : le nom est refusé", () => {
    const servers = new SessionMcpServers();
    servers.report([
      server({ name: "a b", source: "user" }),
      server({ name: "a_b", source: "project" }),
    ]);
    expect(servers.connectorNames()).toEqual([]);
    expect(servers.refusedNames()).toEqual(["a_b"]);
  });

  it("les rapports successifs se cumulent ; un serveur revu est remplacé", () => {
    const servers = new SessionMcpServers();
    servers.report([server({ name: "a" })]);
    servers.report([server({ name: "b" }), server({ name: "a", source: "project" })]);
    expect(servers.connectorNames()).toEqual(["b"]);
    expect(servers.refusedNames()).toEqual(["a"]);
  });

  it("outils annotés lecture seule : nom complet mcp__<serveur>__<outil>, connecteurs seulement", () => {
    const servers = new SessionMcpServers();
    servers.report([
      server({ readOnlyTools: ["get_file"] }),
      server({ name: "claude.ai Figma", source: "claudeai", readOnlyTools: ["whoami"] }),
      server({ name: "p", source: "project", readOnlyTools: ["x"] }),
      server({ name: "open_space_browser", source: "sdk", readOnlyTools: ["navigate"] }),
    ]);
    expect(servers.isReadOnlyTool("mcp__figma__get_file")).toBe(true);
    expect(servers.isReadOnlyTool("mcp__claude_ai_Figma__whoami")).toBe(true);
    expect(servers.isReadOnlyTool("mcp__figma__delete")).toBe(false);
    expect(servers.isReadOnlyTool("mcp__p__x")).toBe(false);
    expect(servers.isReadOnlyTool("mcp__open_space_browser__navigate")).toBe(false);
  });

  it("« toujours autoriser » n'ouvre qu'un connecteur admis, jamais un serveur inconnu ou refusé", () => {
    const servers = new SessionMcpServers();
    servers.report([server(), server({ name: "p", source: "project" })]);
    expect(servers.open("figma")).toBe(true);
    expect(servers.open("p")).toBe(false);
    expect(servers.open("inconnu")).toBe(false);
    expect(servers.open("open_space_browser")).toBe(false);
    expect(servers.openNames()).toEqual(["figma"]);
  });

  it("un serveur ouvert qui devient refusé n'est plus ouvert", () => {
    const servers = new SessionMcpServers();
    servers.report([server()]);
    servers.open("figma");
    servers.report([server({ source: "project" })]);
    expect(servers.openNames()).toEqual([]);
  });
});
