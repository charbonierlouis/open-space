import { describe, expect, it } from "vitest";
import { canonicalResource, isAcceptableEndpoint, sameResource } from "./endpoint-rules";

describe("isAcceptableEndpoint", () => {
  it("https accepté pour tout connecteur", () => {
    expect(isAcceptableEndpoint("https://auth.example/token", "https://mcp.example/mcp")).toBe(
      true,
    );
  });

  it("http refusé pour un connecteur distant, même vers loopback", () => {
    expect(isAcceptableEndpoint("http://auth.example/token", "https://mcp.example/mcp")).toBe(
      false,
    );
    expect(isAcceptableEndpoint("http://127.0.0.1:9/token", "https://mcp.example/mcp")).toBe(false);
  });

  it("http vers loopback accepté seulement si le connecteur est lui-même local", () => {
    expect(isAcceptableEndpoint("http://127.0.0.1:9/token", "http://127.0.0.1:8/mcp")).toBe(true);
    expect(isAcceptableEndpoint("http://localhost:9/token", "http://localhost:8/mcp")).toBe(true);
    expect(isAcceptableEndpoint("http://[::1]:9/token", "http://[::1]:8/mcp")).toBe(true);
  });

  it("connecteur local : http vers un hôte non loopback refusé", () => {
    expect(isAcceptableEndpoint("http://auth.example/token", "http://127.0.0.1:8/mcp")).toBe(false);
  });

  it.each([
    "",
    "pas une url",
    "ftp://a.example/x",
    "javascript:alert(1)",
    "https://u:p@a.example/x",
  ])("refuse %j", (endpoint) => {
    expect(isAcceptableEndpoint(endpoint, "https://mcp.example/mcp")).toBe(false);
  });

  it("refuse un fragment (non permis par la RFC 8414)", () => {
    expect(isAcceptableEndpoint("https://a.example/x#f", "https://mcp.example/mcp")).toBe(false);
  });
});

describe("isAcceptableEndpoint : adresses internes (SSRF)", () => {
  const CONNECTOR = "https://mcp.example/mcp";
  it.each([
    "https://localhost/x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://127.1.2.3/x",
    "https://10.0.0.5/x",
    "https://172.16.0.1/x",
    "https://172.31.255.255/x",
    "https://192.168.1.10/x",
    "https://169.254.169.254/latest/meta-data",
    "https://0.0.0.0/x",
    "https://[fc00::1]/x",
    "https://[fd12:3456::1]/x",
    "https://[fe80::1]/x",
    "https://[::ffff:127.0.0.1]/x",
    "https://[::ffff:10.0.0.1]/x",
    "https://[::ffff:a9fe:a9fe]/x",
  ])("connecteur distant : %s refusé", (endpoint) => {
    expect(isAcceptableEndpoint(endpoint, CONNECTOR)).toBe(false);
  });

  it.each([
    "https://172.32.0.1/x",
    "https://11.0.0.1/x",
    "https://8.8.8.8/x",
    "https://[2001:db8::1]/x",
  ])("adresse publique %s acceptée", (endpoint) => {
    expect(isAcceptableEndpoint(endpoint, CONNECTOR)).toBe(true);
  });

  it.each([
    "https://10.0.0.5/x",
    "https://192.168.1.10/x",
    "https://169.254.169.254/latest/meta-data",
    "https://[fd12::1]/x",
    "https://[::ffff:10.0.0.1]/x",
    "https://app.localhost/x",
  ])("connecteur local : %s (réseau privé) refusé", (endpoint) => {
    expect(isAcceptableEndpoint(endpoint, "http://127.0.0.1:8/mcp")).toBe(false);
  });

  it("connecteur local : une adresse publique en https reste acceptée", () => {
    expect(isAcceptableEndpoint("https://auth.example/x", "http://127.0.0.1:8/mcp")).toBe(true);
    expect(isAcceptableEndpoint("https://8.8.8.8/x", "http://127.0.0.1:8/mcp")).toBe(true);
  });

  it("connecteur local : les adresses de bouclage restent acceptées", () => {
    expect(isAcceptableEndpoint("http://127.0.0.1:9/x", "http://127.0.0.1:8/mcp")).toBe(true);
    expect(isAcceptableEndpoint("https://localhost/x", "http://localhost:8/mcp")).toBe(true);
  });
});

describe("canonicalResource / sameResource (RFC 8707, 9728)", () => {
  it("normalise la casse de l'hôte, le port par défaut et le chemin vide", () => {
    expect(canonicalResource("HTTPS://MCP.Example:443")).toBe("https://mcp.example/");
  });

  it("égalité stricte par ailleurs : chemin et requête comptent", () => {
    expect(sameResource("https://mcp.example/mcp", "https://MCP.example/mcp")).toBe(true);
    expect(sameResource("https://mcp.example/mcp", "https://mcp.example/")).toBe(false);
    expect(sameResource("https://mcp.example/mcp", "https://mcp.example/mcp/")).toBe(false);
    expect(sameResource("https://mcp.example/mcp", "https://autre.example/mcp")).toBe(false);
    expect(sameResource("https://mcp.example/mcp", "http://mcp.example/mcp")).toBe(false);
  });

  it("valeur illisible : jamais égale", () => {
    expect(sameResource("n'importe quoi", "n'importe quoi")).toBe(false);
  });
});
