import { describe, expect, it } from "vitest";
import { describeOAuthConnection } from "./connection-prompt";

const BASE = {
  origin: "https://app.example",
  toolId: "slack",
  name: "Slack",
  connectorUrl: "https://mcp.slack.example/mcp",
  authorizationServerUrl: "https://mcp.slack.example",
};

describe("describeOAuthConnection (confirmation locale en un clic)", () => {
  it("pose « Ouvrir la connexion à <domaine> ? » sans rien collecter", () => {
    const prompt = describeOAuthConnection(BASE);
    expect(prompt.collects).toBe("none");
    expect(prompt.title).toBe("Ouvrir la connexion à mcp.slack.example ?");
    expect(prompt.question).toBe("Ouvrir la connexion à mcp.slack.example ?");
    expect(prompt.lines.join("\n")).toContain("https://app.example");
    expect(prompt.lines.join("\n")).toContain("Slack");
    expect(prompt.storedCredential).toBeUndefined();
  });

  it("serveur d'autorisation identique au connecteur : aucune ligne dédiée", () => {
    const text = describeOAuthConnection(BASE).lines.join("\n");
    expect(text).not.toMatch(/serveur d'autorisation/i);
  });

  it("serveur d'autorisation d'un autre domaine : une ligne le nomme, avec un avertissement", () => {
    const prompt = describeOAuthConnection({
      ...BASE,
      authorizationServerUrl: "https://login.autre.example",
    });
    expect(prompt.lines.join("\n")).toContain("login.autre.example");
    expect(prompt.warnings.join("\n")).toContain("login.autre.example");
  });

  it("nomme l'hôte de authorization_endpoint quand il diffère de l'émetteur", () => {
    const prompt = describeOAuthConnection({
      ...BASE,
      authorizationEndpointUrl: "https://login.piege.example/authorize",
    });
    expect(prompt.lines.join("\n")).toContain("login.piege.example");
    expect(prompt.warnings.join("\n")).toContain("login.piege.example");
    const same = describeOAuthConnection({
      ...BASE,
      authorizationEndpointUrl: "https://mcp.slack.example/authorize",
    });
    expect(same.lines.join("\n")).not.toContain("Page de connexion");
  });

  it("neutralise les caractères de contrôle de l'origine, du nom et de l'identifiant", () => {
    const prompt = describeOAuthConnection({
      ...BASE,
      origin: "https://app.example\u202e",
      name: "Sl\nack",
      toolId: "sl\u0007ack",
    });
    const text = [prompt.title, ...prompt.lines, ...prompt.warnings].join("\n");
    expect(text).not.toContain("\u202e");
    expect(text).not.toContain("\u0007");
    expect(prompt.lines.every((line) => !line.includes("\n"))).toBe(true);
  });

  it("signale un domaine en alphabet punycode (imitation possible)", () => {
    const prompt = describeOAuthConnection({
      ...BASE,
      connectorUrl: "https://xn--slck-9qa.example/mcp",
    });
    expect(prompt.warnings.join("\n")).toMatch(/xn--|imiter/i);
  });

  it("le port d'un connecteur local fait partie du domaine affiché", () => {
    expect(
      describeOAuthConnection({
        ...BASE,
        connectorUrl: "http://127.0.0.1:9000/mcp",
        authorizationServerUrl: "http://127.0.0.1:9000",
      }).title,
    ).toBe("Ouvrir la connexion à 127.0.0.1:9000 ?");
  });

  it("annonce ce qui sera stocké sans jamais parler de clé à saisir", () => {
    const text = describeOAuthConnection(BASE).lines.join("\n");
    expect(text).not.toMatch(/saisi/i);
  });
});
