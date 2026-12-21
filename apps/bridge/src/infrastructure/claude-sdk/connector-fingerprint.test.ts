import { describe, expect, it } from "vitest";
import { connectorFingerprint } from "./connector-fingerprint";

describe("connectorFingerprint (#296)", () => {
  it("est stable et identique pour la même configuration", () => {
    const a = connectorFingerprint({ type: "http", url: "https://mcp.example.com/mcp" });
    expect(a).toBe(connectorFingerprint({ type: "http", url: "https://mcp.example.com/mcp" }));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("change avec le transport, l'adresse, la commande ou les arguments", () => {
    const base = connectorFingerprint({ type: "http", url: "https://a.example/mcp" });
    expect(connectorFingerprint({ type: "sse", url: "https://a.example/mcp" })).not.toBe(base);
    expect(connectorFingerprint({ type: "http", url: "https://b.example/mcp" })).not.toBe(base);
    const stdio = connectorFingerprint({ command: "npx", args: ["a"] });
    expect(connectorFingerprint({ type: "stdio", command: "npx", args: ["a"] })).toBe(stdio);
    expect(connectorFingerprint({ command: "npx", args: ["b"] })).not.toBe(stdio);
    expect(connectorFingerprint({ command: "node", args: ["a"] })).not.toBe(stdio);
  });

  it("ne laisse paraître aucun secret (adresse, arguments, variables)", () => {
    const fp = connectorFingerprint({
      command: "srv",
      args: ["--token", "SECRET-ARG"],
      env: { KEY: "SECRET-ENV" },
    });
    const url = connectorFingerprint({ type: "http", url: "https://x.example/?key=SECRET-URL" });
    for (const value of [fp, url]) expect(value).not.toMatch(/SECRET/);
  });

  it("une variable d'environnement ou un en-tête ne change pas l'empreinte", () => {
    expect(connectorFingerprint({ command: "srv", env: { A: "1" } })).toBe(
      connectorFingerprint({ command: "srv", env: { A: "2" } }),
    );
  });

  it("sans transport reconnaissable : aucune empreinte (jamais autorisé)", () => {
    expect(connectorFingerprint(undefined)).toBeUndefined();
    expect(connectorFingerprint({})).toBeUndefined();
    expect(connectorFingerprint({ type: "http" })).toBeUndefined();
  });

  it("proxy claude.ai : le transport seul compte, son adresse interne est ignorée", () => {
    expect(connectorFingerprint({ type: "claudeai-proxy", url: "https://p/1" })).toBe(
      connectorFingerprint({ type: "claudeai-proxy", url: "https://p/2" }),
    );
  });
});
