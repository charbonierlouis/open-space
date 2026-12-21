import { describe, expect, it } from "vitest";
import { MAX_PROMPT_LINE, MAX_PROMPT_LINES, MAX_PROMPT_TITLE } from "../tools/link-prompt";
import {
  describeAddConnector,
  describeImportDesktopConnector,
  describeRemoveConnector,
  stdioCommandDetails,
} from "./connector-prompts";

const stdio = {
  name: "github",
  transport: "stdio" as const,
  program: "npx",
  args: ["-y", "@acme/github-mcp"],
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
    expect(text).toContain("@acme/github-mcp");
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

describe("describeImportDesktopConnector : accord local d'un import depuis Claude Desktop", () => {
  const base = {
    origin: "https://open-space.example",
    originalName: "my server",
    name: "my-server",
  };

  it("commande locale : noms, programme résolu, nombre d'arguments, noms des variables, sans saisie", () => {
    const prompt = describeImportDesktopConnector({
      ...base,
      transport: "stdio",
      program: "C:\\bin\\youtube-mcp.exe",
      args: ["--region", "eu"],
      environmentNames: ["YT_TOKEN", "YT_REGION"],
      headerNames: [],
    });
    const text = [prompt.title, ...prompt.lines, ...prompt.warnings].join("\n");
    expect(prompt.title).toContain("my-server");
    expect(text).toContain("https://open-space.example");
    expect(text).toContain("my server");
    expect(text).toContain("C:\\bin\\youtube-mcp.exe");
    expect(text).toContain("--region");
    expect(text).toContain("eu");
    expect(text).toContain("YT_TOKEN");
    expect(text).toContain("YT_REGION");
    expect(text).toMatch(/Claude Desktop/);
    expect(prompt.warnings.join(" ")).toMatch(/s'exécutera sur cet ordinateur/);
    expect(prompt.collects).toBe("none");
    expect(prompt.question).toMatch(/Importer/);
  });

  it("lancement d'un script Windows : le script cible est affiché", () => {
    const prompt = describeImportDesktopConnector({
      ...base,
      transport: "stdio",
      program: "C:\\Windows\\System32\\cmd.exe",
      script: "C:\\npm\\npx.cmd",
      args: ["-y", "pkg@1.0.0"],
      environmentNames: [],
      headerNames: [],
    });
    expect(prompt.lines.join("\n")).toContain("C:\\npm\\npx.cmd");
  });

  it("serveur distant : adresse et noms des en-têtes seulement", () => {
    const prompt = describeImportDesktopConnector({
      ...base,
      transport: "http",
      address: "https://mcp.example.com/mcp",
      environmentNames: [],
      headerNames: ["Authorization"],
    });
    const text = prompt.lines.join("\n");
    expect(text).toContain("https://mcp.example.com/mcp");
    expect(text).toContain("Authorization");
    expect(prompt.collects).toBe("none");
  });

  it("neutralise les caractères de contrôle d'un nom hostile et borne le texte", () => {
    const prompt = describeImportDesktopConnector({
      ...base,
      originalName: "evil\u001b[2J\nname",
      name: "evil",
      transport: "stdio",
      program: "x",
      args: [],
      environmentNames: Array.from({ length: 500 }, (_, i) => `VAR_${i}`),
      headerNames: [],
    });
    expect([prompt.title, ...prompt.lines].join("\n")).not.toContain("\u001b");
    expect(prompt.lines.length).toBeLessThanOrEqual(MAX_PROMPT_LINES);
    expect(prompt.lines.every((l) => l.length <= MAX_PROMPT_LINE)).toBe(true);
  });
});

describe("describeImportDesktopConnector : avertissements de la commande", () => {
  const stdioInput = (program: string, args: string[], script?: string) => ({
    origin: "https://open-space.example",
    originalName: "x",
    name: "x",
    transport: "stdio" as const,
    program,
    ...(script === undefined ? {} : { script }),
    args,
    environmentNames: [],
    headerNames: [],
  });
  const warnings = (input: ReturnType<typeof stdioInput>) =>
    describeImportDesktopConnector(input).warnings.join(" ");

  it("npx -y sans version, interpréteur avec -e / -c, arguments non ASCII", () => {
    expect(warnings(stdioInput("/usr/bin/npx", ["-y", "pkg"]))).toMatch(/npx -y/);
    expect(warnings(stdioInput("/usr/bin/npx", ["-y", "pkg@1.0.0"]))).not.toMatch(/npx -y/);
    expect(warnings(stdioInput("/usr/bin/node", ["-e", "1"]))).toMatch(/évaluation en ligne/);
    expect(warnings(stdioInput("/usr/bin/python3", ["-c", "1"]))).toMatch(/évaluation en ligne/);
    expect(warnings(stdioInput("/usr/bin/x", ["раураl"]))).toMatch(/non ASCII/);
  });

  it("pour un .cmd, les détecteurs visent le script cible et ses arguments", () => {
    const text = warnings(stdioInput("C:\\Windows\\cmd.exe", ["-y", "pkg"], "C:\\npm\\npx.cmd"));
    expect(text).toMatch(/npx -y/);
  });
});

describe("stdioCommandDetails : partagé par l'ajout et l'import", () => {
  it("liste les arguments numérotés et les avertissements", () => {
    const details = stdioCommandDetails("npx", ["-y", "pkg"]);
    expect(details.argumentLines).toEqual(["  Arguments :", "    1. -y", "    2. pkg"]);
    expect(details.warnings.length).toBeGreaterThanOrEqual(2);
    expect(stdioCommandDetails("x", []).argumentLines).toEqual(["  Arguments : (aucun)"]);
  });
});
