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
