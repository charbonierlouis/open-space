import { describe, expect, it } from "vitest";
import {
  describeLinkRequest,
  MAX_PROMPT_LINE,
  MAX_PROMPT_LINES,
  MAX_PROMPT_TITLE,
  MAX_PROMPT_WARNING,
  MAX_PROMPT_WARNINGS,
  type LinkPrompt,
  type LinkRequestInput,
} from "./link-prompt";

const stdioInput = (over: Partial<LinkRequestInput> = {}): LinkRequestInput => ({
  origin: "https://app.example",
  toolId: "github",
  name: "GitHub",
  fingerprint: "0123456789abcdef0123",
  changed: false,
  target: { kind: "stdio", program: "/usr/bin/npx", args: ["-y", "@acme/mcp@1.0.0"] },
  ...over,
});

describe("describeLinkRequest", () => {
  it("affiche origine, nom, programme résolu et arguments un par ligne, empreinte courte", () => {
    const prompt = describeLinkRequest(stdioInput());
    const text = prompt.lines.join("\n");
    expect(text).toContain("https://app.example");
    expect(text).toContain("GitHub");
    expect(text).toContain("/usr/bin/npx");
    expect(prompt.lines).toContain("    1. -y");
    expect(prompt.lines).toContain("    2. @acme/mcp@1.0.0");
    expect(text).toContain("0123456789ab");
    expect(text).not.toContain("0123456789abc");
    expect(prompt.collects).toBe("environment");
  });

  it("avertit que la commande s'exécute sur cet ordinateur avec les droits de l'utilisateur", () => {
    expect(describeLinkRequest(stdioInput()).warnings.join(" ")).toMatch(/cet ordinateur.*droits/i);
  });

  it("avertit pour « npx -y » sans version, pas quand la version est fixée", () => {
    const unpinned = stdioInput({
      target: { kind: "stdio", program: "/usr/bin/npx", args: ["-y", "@acme/mcp"] },
    });
    expect(describeLinkRequest(unpinned).warnings.join(" ")).toMatch(/version/i);
    expect(describeLinkRequest(stdioInput()).warnings.join(" ")).not.toMatch(/sans version/i);
    const bare = stdioInput({
      target: { kind: "stdio", program: "/usr/bin/npx", args: ["--yes", "serveur"] },
    });
    expect(describeLinkRequest(bare).warnings.join(" ")).toMatch(/sans version/i);
  });

  it("serveur distant : URL, clé demandée, avertissement sur l'adresse exacte", () => {
    const prompt = describeLinkRequest(
      stdioInput({ target: { kind: "remote", transport: "http", url: "https://mcp.example/x" } }),
    );
    expect(prompt.lines.join("\n")).toContain("https://mcp.example/x");
    expect(prompt.collects).toBe("access_key");
    expect(prompt.warnings.join(" ")).toMatch(/cette adresse/i);
  });

  it("plugin : chemin réel et avertissement sur les hooks", () => {
    const prompt = describeLinkRequest(
      stdioInput({ target: { kind: "plugin", realPath: "/home/u/.open-space/plugins/a" } }),
    );
    expect(prompt.lines.join("\n")).toContain("/home/u/.open-space/plugins/a");
    expect(prompt.warnings.join(" ")).toMatch(/hooks/i);
    expect(prompt.collects).toBe("none");
  });

  it("signale le remplacement d'une autorisation existante (changed)", () => {
    const prompt = describeLinkRequest(stdioInput({ changed: true }));
    expect(prompt.warnings.join(" ")).toMatch(/remplace/i);
  });

  it("neutralise les séquences ANSI et de contrôle venues de la page", () => {
    const prompt = describeLinkRequest(
      stdioInput({
        name: "Gentil\u001b[2J\u001b]0;pwn\u0007",
        origin: "https://a.example‮",
        target: { kind: "stdio", program: "/bin/x\u001b[31m", args: ["a\u009bb"] },
      }),
    );
    const everything = [...prompt.lines, ...prompt.warnings, prompt.title].join("\n");
    // eslint-disable-next-line no-control-regex -- vérifie justement l'absence de contrôle
    expect(everything).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f‮]/);
    expect(everything).toContain("[U+001B]");
  });

  it.each([
    ["node", ["-e", "console.log(1)"]],
    ["/usr/bin/python3", ["-c", "print(1)"]],
    ["bash", ["-c", "echo"]],
    ["sh", ["-c", "echo"]],
  ])("avertit pour un interpréteur avec évaluation en ligne (%s)", (program, args) => {
    const text = describeLinkRequest({
      origin: "https://app.example",
      toolId: "o",
      name: "O",
      fingerprint: "0123456789abcdef",
      changed: false,
      target: { kind: "stdio", program, args },
    }).warnings.join(" ");
    expect(text).toMatch(/évaluation en ligne|code passé en argument/i);
  });

  it("avertit pour des caractères non ASCII dans les arguments", () => {
    const text = describeLinkRequest({
      origin: "https://app.example",
      toolId: "o",
      name: "O",
      fingerprint: "0123456789abcdef",
      changed: false,
      target: { kind: "stdio", program: "/usr/bin/npx", args: ["-y", "pаquet@1.0.0"] },
    }).warnings.join(" ");
    expect(text).toMatch(/non ASCII/i);
  });

  it("plugin : avertit qu'il peut modifier les autorisations des outils (hooks)", () => {
    const text = describeLinkRequest({
      origin: "https://app.example",
      toolId: "o",
      name: "O",
      fingerprint: "0123456789abcdef",
      changed: false,
      target: { kind: "plugin", realPath: "/p/a" },
    }).warnings.join(" ");
    expect(text).toMatch(/modifier les autorisations des outils/i);
  });

  it("serveur distant : avertit que l'annotation lecture seule est déclarée par le serveur", () => {
    const text = describeLinkRequest({
      origin: "https://app.example",
      toolId: "o",
      name: "O",
      fingerprint: "0123456789abcdef",
      changed: false,
      target: { kind: "remote", transport: "http", url: "https://mcp.example/x" },
    }).warnings.join(" ");
    expect(text).toMatch(/lecture seule.*déclarée par le serveur/i);
  });
});

describe("describeLinkRequest : bornes garanties à la source (#156)", () => {
  const within = (prompt: LinkPrompt) => {
    expect(prompt.title.length).toBeLessThanOrEqual(MAX_PROMPT_TITLE);
    expect(prompt.lines.length).toBeLessThanOrEqual(MAX_PROMPT_LINES);
    for (const line of prompt.lines) expect(line.length).toBeLessThanOrEqual(MAX_PROMPT_LINE);
    expect(prompt.warnings.length).toBeLessThanOrEqual(MAX_PROMPT_WARNINGS);
    for (const w of prompt.warnings) expect(w.length).toBeLessThanOrEqual(MAX_PROMPT_WARNING);
  };

  it("un nom de 80 caractères invisibles (chacun devient [U+200B]) reste sous la borne du titre", () => {
    const prompt = describeLinkRequest(stdioInput({ name: "\u200b".repeat(80) }));
    within(prompt);
    expect(prompt.title.endsWith("…")).toBe(true);
    expect(prompt.title).toContain("[U+200B]");
  });

  it("un nom entouré de très nombreux espaces reste borné", () => {
    const prompt = describeLinkRequest(stdioInput({ name: `${" ".repeat(5000)}GitHub` }));
    within(prompt);
  });

  it("un titre court n'est pas modifié", () => {
    expect(describeLinkRequest(stdioInput()).title).toBe(
      "Demande de liaison de l'outil « GitHub »",
    );
  });

  it("un dossier de plugin très long (liens symboliques) et une URL longue restent bornés", () => {
    const plugin = describeLinkRequest(
      stdioInput({ target: { kind: "plugin", realPath: `/p/${"\u202e".repeat(2000)}` } }),
    );
    within(plugin);
    const remote = describeLinkRequest(
      stdioInput({
        target: {
          kind: "remote",
          transport: "http",
          url: `https://a.example/${"\u200b".repeat(500)}`,
        },
      }),
    );
    within(remote);
  });

  it("des arguments très nombreux et très longs restent bornés", () => {
    const args = Array.from({ length: 150 }, () => "\u200b".repeat(300));
    within(
      describeLinkRequest(stdioInput({ target: { kind: "stdio", program: "/usr/bin/x", args } })),
    );
  });
});
