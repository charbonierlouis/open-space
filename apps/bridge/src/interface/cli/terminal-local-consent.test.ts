import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { describeBrowserInstall } from "../../domain/browser/install-prompt";
import { describeLinkRequest, type LinkPrompt } from "../../domain/tools/link-prompt";
import { describePreregisteredOAuthClient } from "../../domain/tools/oauth/preregistered-client-prompt";
import { PREREGISTERED_REDIRECT_URI } from "../../domain/tools/oauth/preregistered-client";
import { TerminalLocalConsent } from "./terminal-local-consent";

const SECRET = "SUPER-SECRET-VALUE-123";

function prompt(kind: "stdio" | "remote" | "plugin"): LinkPrompt {
  return describeLinkRequest({
    origin: "https://app.example",
    toolId: "outil",
    name: "Outil",
    fingerprint: "0123456789abcdef",
    changed: false,
    target:
      kind === "stdio"
        ? { kind: "stdio", program: "/usr/bin/npx", args: ["-y", "x@1.0.0"] }
        : kind === "remote"
          ? { kind: "remote", transport: "http", url: "https://mcp.example/x" }
          : { kind: "plugin", realPath: "/p/a" },
  });
}

function setup(
  lines: string[],
  options: { interactive?: boolean; timeoutMs?: number; ignoreInputMs?: number } = {},
) {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk: Buffer) => (written += chunk.toString("utf8")));
  const consent = new TerminalLocalConsent({
    input,
    output,
    interactive: options.interactive ?? true,
    // Les tests écrivent leurs réponses d'avance : pas de fenêtre d'ignorance sauf demande.
    ignoreInputMs: options.ignoreInputMs ?? 0,
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
  });
  for (const line of lines) input.write(`${line}\n`);
  return { consent, output: () => written, input };
}

const signal = () => new AbortController().signal;

describe("TerminalLocalConsent : question personnalisée (téléchargement du navigateur)", () => {
  const download = () =>
    describeBrowserInstall({
      origin: "https://app.example",
      directory: "/home/u/.open-space/browsers",
    });

  it("pose la question du domaine plutôt que « Relier cet outil ? »", async () => {
    const { consent, output } = setup(["non"]);
    await consent.ask(download(), signal());
    expect(output()).toContain("Télécharger Chromium");
    expect(output()).not.toContain("Relier cet outil");
  });

  it("accord sans saisie secrète, refus par défaut", async () => {
    expect(await setup(["oui"]).consent.ask(download(), signal())).toEqual({ approved: true });
    expect(await setup([""]).consent.ask(download(), signal())).toEqual({ approved: false });
  });
});

describe("TerminalLocalConsent", () => {
  it("n'est pas interactif sans terminal (flux qui ne sont pas des TTY)", () => {
    const consent = new TerminalLocalConsent({
      input: new PassThrough(),
      output: new PassThrough(),
    });
    expect(consent.interactive).toBe(false);
  });

  it("affiche la demande (titre, lignes, avertissements) avant de demander l'accord", async () => {
    const { consent, output } = setup(["non"]);
    await consent.ask(prompt("stdio"), signal());
    const text = output();
    expect(text).toContain("Demande de liaison");
    expect(text).toContain("/usr/bin/npx");
    expect(text).toMatch(/Avertissement/);
    expect(text).toMatch(/cet ordinateur/);
  });

  it.each(["", "non", "n", "peut-être", "OUI!", "ouii"])(
    "refus par défaut pour la réponse %j",
    async (answer) => {
      const { consent } = setup([answer]);
      expect(await consent.ask(prompt("plugin"), signal())).toEqual({ approved: false });
    },
  );

  it.each(["oui", "O", "yes", "Y", " oui "])(
    "accord pour la réponse %j (plugin : aucune saisie)",
    async (answer) => {
      const { consent } = setup([answer]);
      expect(await consent.ask(prompt("plugin"), signal())).toEqual({ approved: true });
    },
  );

  it("fin du flux sans réponse : refus", async () => {
    const { consent, input } = setup([]);
    const decision = consent.ask(prompt("plugin"), signal());
    input.end();
    expect(await decision).toEqual({ approved: false });
  });

  it("serveur distant : clé Bearer par défaut, saisie masquée (jamais réaffichée)", async () => {
    const { consent, output } = setup(["oui", "", SECRET]);
    const decision = await consent.ask(prompt("remote"), signal());
    expect(decision).toEqual({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: `Bearer ${SECRET}` } },
    });
    expect(output()).not.toContain(SECRET);
  });

  it("serveur distant : en-tête au choix", async () => {
    const { consent } = setup(["oui", "X-Api-Key", SECRET]);
    expect(await consent.ask(prompt("remote"), signal())).toEqual({
      approved: true,
      credential: { kind: "headers", headers: { "X-Api-Key": SECRET } },
    });
  });

  it("clé déjà rangée : la question dit « Entrée = garder la clé rangée », pas « aucune clé »", async () => {
    const stored = describeLinkRequest({
      origin: "https://app.example",
      toolId: "outil",
      name: "Outil",
      fingerprint: "0123456789abcdef",
      changed: false,
      storedCredential: true,
      target: { kind: "remote", transport: "http", url: "https://mcp.example/x" },
    });
    expect(stored.storedCredential).toBe(true);
    const { consent, output } = setup(["oui", "", ""]);
    expect(await consent.ask(stored, signal())).toEqual({ approved: true });
    expect(output()).toContain("Entrée = garder la clé rangée");
    expect(output()).not.toContain("Entrée = aucune clé");
  });

  it("sans clé rangée : la question reste « Entrée = aucune clé »", async () => {
    const { consent, output } = setup(["oui", "", ""]);
    await consent.ask(prompt("remote"), signal());
    expect(output()).toContain("Entrée = aucune clé");
    expect(output()).not.toContain("garder la clé rangée");
  });

  it("clé rangée : « - » demande de la supprimer (clearCredential), le libellé le dit", async () => {
    const stored = { ...prompt("remote"), storedCredential: true };
    const { consent, output } = setup(["oui", "", "-"]);
    expect(await consent.ask(stored, signal())).toEqual({
      approved: true,
      clearCredential: true,
    });
    expect(output()).toContain("- = la supprimer");
  });

  it("sans clé rangée : « - » est une clé comme une autre, sans geste d'effacement", async () => {
    const { consent, output } = setup(["oui", "", "-"]);
    expect(await consent.ask(prompt("remote"), signal())).toEqual({
      approved: true,
      credential: { kind: "headers", headers: { Authorization: "Bearer -" } },
    });
    expect(output()).not.toContain("la supprimer");
  });

  it("variables rangées : « - » comme premier nom supprime la clé rangée", async () => {
    const stored = { ...prompt("stdio"), storedCredential: true };
    const { consent, output } = setup(["oui", "-"]);
    expect(await consent.ask(stored, signal())).toEqual({
      approved: true,
      clearCredential: true,
    });
    expect(output()).toContain("- pour supprimer");
  });

  it("serveur distant : clé vide = accord sans clé", async () => {
    const { consent } = setup(["oui", "", ""]);
    expect(await consent.ask(prompt("remote"), signal())).toEqual({ approved: true });
  });

  it("serveur distant : en-tête invalide, nouvel essai puis abandon = refus", async () => {
    const { consent, output } = setup(["oui", "Mauvais Nom", SECRET, "X-Ok", SECRET]);
    const decision = await consent.ask(prompt("remote"), signal());
    expect(decision).toEqual({
      approved: true,
      credential: { kind: "headers", headers: { "X-Ok": SECRET } },
    });
    expect(output()).toMatch(/invalide/);
    expect(output()).not.toContain(SECRET);
  });

  it("commande locale : variables d'environnement secrètes à valeur masquée", async () => {
    const { consent, output } = setup(["oui", "GITHUB_TOKEN", SECRET, "AUTRE", "v2", ""]);
    expect(await consent.ask(prompt("stdio"), signal())).toEqual({
      approved: true,
      credential: { kind: "env", env: { GITHUB_TOKEN: SECRET, AUTRE: "v2" } },
    });
    expect(output()).not.toContain(SECRET);
  });

  it("commande locale : aucune variable = accord sans identifiant", async () => {
    const { consent } = setup(["oui", ""]);
    expect(await consent.ask(prompt("stdio"), signal())).toEqual({ approved: true });
  });

  it("interrompue (arrêt du bridge) : refus", async () => {
    const { consent } = setup([]);
    const controller = new AbortController();
    const decision = consent.ask(prompt("plugin"), controller.signal);
    controller.abort();
    expect(await decision).toEqual({ approved: false });
  });

  it("délai dépassé sans réponse : refus avec la raison « timeout »", async () => {
    const { consent, output } = setup([], { timeoutMs: 30 });
    expect(await consent.ask(prompt("plugin"), signal())).toEqual({
      approved: false,
      reason: "timeout",
    });
    expect(output()).toMatch(/délai dépassé/i);
  });

  it("la réponse donnée à temps n'est pas un délai dépassé", async () => {
    const { consent } = setup(["oui"], { timeoutMs: 5_000 });
    expect(await consent.ask(prompt("plugin"), signal())).toEqual({ approved: true });
  });

  it("ignore la saisie tapée d'avance (reçue juste après l'affichage de la demande)", async () => {
    const { consent, input } = setup(["oui"], { ignoreInputMs: 80 });
    const decision = consent.ask(prompt("plugin"), signal());
    // Réponse volontaire, après la fenêtre d'ignorance.
    setTimeout(() => input.write("non\n"), 150);
    expect(await decision).toEqual({ approved: false });
  });
});

describe("TerminalLocalConsent : client OAuth préenregistré (#286)", () => {
  const clientPrompt = () =>
    describePreregisteredOAuthClient({
      origin: "https://app.example",
      toolId: "figma",
      name: "Figma",
      connectorUrl: "https://mcp.figma.example/mcp",
      authorizationServerUrl: "https://mcp.figma.example",
      redirectUri: PREREGISTERED_REDIRECT_URI,
    });

  it("affiche l'explication et l'adresse de retour exacte avant de demander l'accord", async () => {
    const { consent, output } = setup(["non"]);
    await consent.ask(clientPrompt(), signal());
    expect(output()).toContain("n'accepte pas la connexion automatique");
    expect(output()).toContain(PREREGISTERED_REDIRECT_URI);
    expect(output()).not.toMatch(/En-tête de la clé|Clé d'accès/);
  });

  it("refus par défaut", async () => {
    expect(await setup([""]).consent.ask(clientPrompt(), signal())).toEqual({ approved: false });
  });

  it("identifiant puis secret masqué : renvoyés dans oauthClient, secret jamais réaffiché", async () => {
    const { consent, output } = setup(["oui", "mon-client-id", SECRET]);
    expect(await consent.ask(clientPrompt(), signal())).toEqual({
      approved: true,
      oauthClient: { clientId: "mon-client-id", clientSecret: SECRET },
    });
    expect(output()).not.toContain(SECRET);
    expect(output()).toMatch(/Identifiant client/);
    expect(output()).toMatch(/secret/i);
  });

  it("secret vide : client public", async () => {
    const { consent } = setup(["oui", "mon-client-id", ""]);
    expect(await consent.ask(clientPrompt(), signal())).toEqual({
      approved: true,
      oauthClient: { clientId: "mon-client-id" },
    });
  });

  it("identifiant vide ou invalide : nouvel essai, puis abandon = refus, sans reprendre la saisie", async () => {
    const retry = setup(["oui", "", "", "bon-id", ""]);
    expect(await retry.consent.ask(clientPrompt(), signal())).toEqual({
      approved: true,
      oauthClient: { clientId: "bon-id" },
    });
    expect(retry.output()).toMatch(/invalide/);
    const giveUp = setup(["oui", "", "", "", "", "", ""]);
    expect(await giveUp.consent.ask(clientPrompt(), signal())).toEqual({ approved: false });
  });

  it("fin du flux pendant la saisie : refus", async () => {
    const { consent, input } = setup(["oui"]);
    const decision = consent.ask(clientPrompt(), signal());
    input.end();
    expect(await decision).toEqual({ approved: false });
  });
});
