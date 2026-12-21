import { describe, expect, it } from "vitest";
import type { TrustedConnector } from "./connector-trust";
import { SessionMcpServers } from "./session-mcp-servers";

const trusting =
  (...allowed: TrustedConnector[]) =>
  (c: TrustedConnector) =>
    allowed.some(
      (a) => a.source === c.source && a.name === c.name && a.fingerprint === c.fingerprint,
    );

const server = (name: string, source: string, fingerprint?: string) => ({
  name,
  source,
  ...(fingerprint === undefined ? {} : { fingerprint }),
  readOnlyTools: [] as string[],
});

describe("SessionMcpServers.trustedNames (#296)", () => {
  it("source, nom et empreinte identiques : le nom normalisé est autorisé", () => {
    const s = new SessionMcpServers();
    s.report([server("claude.ai Figma", "claudeai", "f1")]);
    const ok = trusting({ source: "claudeai", name: "claude.ai Figma", fingerprint: "f1" });
    expect(s.trustedNames(ok)).toEqual(["claude_ai_Figma"]);
  });

  it("autre empreinte, autre source ou empreinte inconnue : pas autorisé", () => {
    const s = new SessionMcpServers();
    s.report([server("a", "user", "f2"), server("b", "claudeai", "f1"), server("c", "user")]);
    const ok = trusting(
      { source: "user", name: "a", fingerprint: "f1" },
      { source: "user", name: "b", fingerprint: "f1" },
      { source: "user", name: "c", fingerprint: "f1" },
    );
    expect(s.trustedNames(ok)).toEqual([]);
  });

  it("un connecteur managed n'est jamais autorisé d'office", () => {
    const s = new SessionMcpServers();
    s.report([server("a", "managed", "f1")]);
    expect(s.trustedNames(() => true)).toEqual([]);
  });

  it("un plugin, un serveur refusé ou un serveur interne ne le sont jamais", () => {
    const s = new SessionMcpServers();
    s.report([
      server("p", "plugin", "f"),
      server("q", "project", "f"),
      server("open_space_x", "user", "f"),
    ]);
    expect(s.trustedNames(() => true)).toEqual([]);
  });

  it("deux serveurs au même nom normalisé : autorisé seulement si tous le sont", () => {
    const s = new SessionMcpServers();
    s.report([server("a b", "user", "f1"), server("a_b", "claudeai", "f2")]);
    const one = trusting({ source: "user", name: "a b", fingerprint: "f1" });
    expect(s.trustedNames(one)).toEqual([]);
    const both = trusting(
      { source: "user", name: "a b", fingerprint: "f1" },
      { source: "claudeai", name: "a_b", fingerprint: "f2" },
    );
    expect(s.trustedNames(both)).toEqual(["a_b"]);
  });

  it("relu à chaque appel : retirer l'autorisation retire le nom", () => {
    const s = new SessionMcpServers();
    s.report([server("a", "user", "f1")]);
    let allowed = true;
    expect(s.trustedNames(() => allowed)).toEqual(["a"]);
    allowed = false;
    expect(s.trustedNames(() => allowed)).toEqual([]);
  });
});
