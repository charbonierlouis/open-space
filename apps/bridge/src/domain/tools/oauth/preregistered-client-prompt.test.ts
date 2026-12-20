import { describe, expect, it } from "vitest";
import {
  MAX_PROMPT_LINE,
  MAX_PROMPT_LINES,
  MAX_PROMPT_QUESTION,
  MAX_PROMPT_TITLE,
  MAX_PROMPT_WARNING,
  MAX_PROMPT_WARNINGS,
} from "../link-prompt";
import { describePreregisteredOAuthClient } from "./preregistered-client-prompt";
import { PREREGISTERED_REDIRECT_URI } from "./preregistered-client";

const BASE = {
  origin: "https://app.example",
  toolId: "figma",
  name: "Figma",
  connectorUrl: "https://mcp.figma.example/mcp",
  authorizationServerUrl: "https://mcp.figma.example",
  redirectUri: PREREGISTERED_REDIRECT_URI,
};

const text = (input = BASE): string => {
  const prompt = describePreregisteredOAuthClient(input);
  return [prompt.title, ...prompt.lines, ...prompt.warnings, prompt.question ?? ""].join("\n");
};

describe("describePreregisteredOAuthClient (demande locale d'un client préenregistré)", () => {
  it("collecte un client OAuth, jamais une clé fixe", () => {
    const prompt = describePreregisteredOAuthClient(BASE);
    expect(prompt.collects).toBe("oauth_client");
    expect(text()).not.toMatch(/En-tête de la clé|Clé d'accès/);
  });

  it("explique le refus en nommant le domaine du connecteur", () => {
    expect(text()).toContain(
      "mcp.figma.example n'accepte pas la connexion automatique d'Open Space",
    );
  });

  it("affiche l'adresse de retour exacte à déclarer chez le service", () => {
    const prompt = describePreregisteredOAuthClient(BASE);
    expect(prompt.lines.join("\n")).toContain(PREREGISTERED_REDIRECT_URI);
  });

  it("affiche l'adresse de retour reçue (port réel du récepteur)", () => {
    const uri = "http://127.0.0.1:45555/oauth/callback";
    const prompt = describePreregisteredOAuthClient({ ...BASE, redirectUri: uri });
    expect(prompt.lines.join("\n")).toContain(uri);
    expect(prompt.lines.join("\n")).not.toContain(PREREGISTERED_REDIRECT_URI);
  });

  it("demande l'identifiant client puis le secret facultatif, sans promettre un service", () => {
    const body = text();
    expect(body).toMatch(/identifiant client/i);
    expect(body).toMatch(/secret/i);
    expect(body).not.toMatch(/figma fonctionne|fonctionnera|garanti/i);
  });

  it("affiche l'origine, l'outil et l'adresse du connecteur", () => {
    const body = text();
    expect(body).toContain("https://app.example");
    expect(body).toContain("Figma (figma)");
    expect(body).toContain("https://mcp.figma.example/mcp");
  });

  it("serveur d'autorisation d'un autre domaine : nommé avec un avertissement", () => {
    const prompt = describePreregisteredOAuthClient({
      ...BASE,
      authorizationServerUrl: "https://login.autre.example",
    });
    expect(prompt.lines.join("\n")).toContain("login.autre.example");
    expect(prompt.warnings.join("\n")).toContain("login.autre.example");
  });

  it("neutralise tout le texte reçu", () => {
    const body = text({
      ...BASE,
      origin: "https://app.example\u202e",
      name: "Fi\ngma",
      toolId: "fi\u0007gma",
      connectorUrl: "https://mcp.figma.example/\u0000mcp",
    });
    expect(body).not.toContain("\u202e");
    expect(body).not.toContain("\u0007");
    expect(body).not.toContain("\u0000");
    expect(body).not.toContain("Fi\ngma");
  });

  it("reste dans les bornes d'affichage même avec des entrées démesurées", () => {
    const long = "é".repeat(50_000);
    const prompt = describePreregisteredOAuthClient({
      origin: long,
      toolId: long,
      name: long,
      connectorUrl: `https://${long}.example/mcp`,
      authorizationServerUrl: `https://${long}.autre.example`,
      redirectUri: PREREGISTERED_REDIRECT_URI,
    });
    expect(prompt.title.length).toBeLessThanOrEqual(MAX_PROMPT_TITLE);
    expect(prompt.lines.length).toBeLessThanOrEqual(MAX_PROMPT_LINES);
    for (const line of prompt.lines) expect(line.length).toBeLessThanOrEqual(MAX_PROMPT_LINE);
    expect(prompt.warnings.length).toBeLessThanOrEqual(MAX_PROMPT_WARNINGS);
    for (const w of prompt.warnings) expect(w.length).toBeLessThanOrEqual(MAX_PROMPT_WARNING);
    expect((prompt.question ?? "").length).toBeLessThanOrEqual(MAX_PROMPT_QUESTION);
  });
});
