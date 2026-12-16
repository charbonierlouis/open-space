import { describe, expect, it } from "vitest";
import { addressDomain, suggestConnectorName, transportOfAddress } from "./connector-address";

describe("addressDomain : le domaine affiché d'une adresse", () => {
  it("le nom d'hôte, sans « www. »", () => {
    expect(addressDomain("https://mcp.slack.com/mcp")).toBe("mcp.slack.com");
    expect(addressDomain("https://www.exemple.fr/sse")).toBe("exemple.fr");
  });

  it("ignore la casse et les espaces autour", () => {
    expect(addressDomain("  HTTPS://API.Exemple.COM/mcp  ")).toBe("api.exemple.com");
  });

  it("une adresse illisible n'a pas de domaine", () => {
    expect(addressDomain("pas une adresse")).toBeNull();
    expect(addressDomain("")).toBeNull();
  });
});

describe("suggestConnectorName : le nom proposé", () => {
  it("le nom annoncé par le serveur d'abord", () => {
    expect(suggestConnectorName("Linear", "https://mcp.linear.app/mcp")).toBe("Linear");
  });

  it("sinon le domaine de l'adresse", () => {
    expect(suggestConnectorName(undefined, "https://mcp.linear.app/mcp")).toBe("mcp.linear.app");
    expect(suggestConnectorName("   ", "https://www.exemple.fr/mcp")).toBe("exemple.fr");
  });

  it("le nom annoncé est rogné aux bornes d'un nom d'outil", () => {
    const suggested = suggestConnectorName("x".repeat(500), "https://exemple.fr/mcp");
    expect(suggested.length).toBeLessThanOrEqual(80);
    expect(suggested.length).toBeGreaterThan(0);
  });

  it("adresse illisible et aucun nom : chaîne vide", () => {
    expect(suggestConnectorName(undefined, "n'importe quoi")).toBe("");
  });
});

describe("transportOfAddress : le transport quand le serveur ne l'a pas dit", () => {
  it("« /sse » (avec ou sans barre finale) donne sse, sinon http", () => {
    expect(transportOfAddress("https://exemple.fr/sse")).toBe("sse");
    expect(transportOfAddress("https://exemple.fr/SSE/")).toBe("sse");
    expect(transportOfAddress("https://exemple.fr/mcp")).toBe("http");
    expect(transportOfAddress("illisible")).toBe("http");
  });
});
