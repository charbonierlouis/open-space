import { describe, expect, it } from "vitest";
import { MAX_PROMPT_LINE, MAX_PROMPT_LINES, MAX_PROMPT_TITLE } from "../tools/link-prompt";
import { describeAddConnector, describeRemoveConnector } from "./connector-prompts";

const stdio = {
  name: "github",
  transport: "stdio" as const,
  program: "npx",
  args: ["-y", "@acme/github-mcp@1.0.0"],
};
const remote = { name: "figma", transport: "http" as const, url: "https://mcp.figma.com/mcp" };

describe("describeAddConnector : accord local d'un ajout à Claude Code", () => {
  it("commande locale : origine, nom, programme résolu, arguments et avertissement d'exécution", () => {
    const prompt = describeAddConnector({
      origin: "https://open-space.example",
      draft: stdio,
      resolvedProgram: "/usr/bin/npx",
    });
    const text = [prompt.title, ...prompt.lines, ...prompt.warnings].join("\n");
    expect(prompt.title).toContain("github");
    expect(text).toContain("https://open-space.example");
    expect(text).toContain("npx");
    expect(text).toContain("/usr/bin/npx");
    expect(text).toContain("@acme/github-mcp@1.0.0");
    expect(prompt.warnings.join(" ")).toMatch(/s'exécutera sur cet ordinateur/);
    expect(prompt.warnings.join(" ")).toMatch(/npx -y/);
    expect(prompt.collects).toBe("environment");
    expect(prompt.question).toMatch(/Ajouter/);
  });

  it("serveur distant : adresse complète, saisie masquée d'une clé d'accès", () => {
    const prompt = describeAddConnector({
      origin: "https://open-space.example",
      draft: remote,
    });
    expect(prompt.lines.join("\n")).toContain("https://mcp.figma.com/mcp");
    expect(prompt.collects).toBe("access_key");
    expect(prompt.warnings.length).toBeGreaterThan(0);
  });

  it("dit que le connecteur sera ajouté à Claude Code, portée utilisateur", () => {
    const prompt = describeAddConnector({ origin: "https://o.example", draft: remote });
    expect(prompt.lines.join("\n")).toMatch(/Claude Code/);
    expect(prompt.lines.join("\n")).toMatch(/utilisateur/);
  });

  it("neutralise l'origine et reste dans les bornes d'affichage", () => {
    const prompt = describeAddConnector({
      origin: "https://x.example\u202e\n" + "z".repeat(10_000),
      draft: { ...stdio, args: Array.from({ length: 500 }, () => "a".repeat(10_000)) },
      resolvedProgram: "/usr/bin/npx",
    });
    expect(prompt.title.length).toBeLessThanOrEqual(MAX_PROMPT_TITLE);
    expect(prompt.lines.length).toBeLessThanOrEqual(MAX_PROMPT_LINES);
    for (const line of prompt.lines) expect(line.length).toBeLessThanOrEqual(MAX_PROMPT_LINE);
    expect(prompt.lines.join("")).not.toContain("\u202e");
  });
});

describe("describeRemoveConnector : accord local d'un retrait", () => {
  it("nomme le connecteur, ne collecte rien et pose sa propre question", () => {
    const prompt = describeRemoveConnector({
      origin: "https://open-space.example",
      name: "figma",
      transport: "http",
    });
    expect(prompt.title).toContain("figma");
    expect(prompt.collects).toBe("none");
    expect(prompt.question).toMatch(/Retirer/);
    expect(prompt.lines.join("\n")).toContain("https://open-space.example");
    expect(prompt.warnings.join(" ")).toMatch(/Claude Code/);
  });

  it("neutralise un nom hostile (il vient de la configuration de l'utilisateur)", () => {
    const prompt = describeRemoveConnector({
      origin: "https://o.example",
      name: "a\u202eb\u0007",
      transport: "stdio",
    });
    expect(prompt.title).not.toContain("\u202e");
    expect(prompt.title).not.toContain("\u0007");
    expect(prompt.title).toContain("[U+202E]");
  });
});
