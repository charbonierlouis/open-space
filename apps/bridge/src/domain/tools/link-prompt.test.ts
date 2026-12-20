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

const pluginInput = (over: Partial<LinkRequestInput> = {}): LinkRequestInput => ({
  origin: "https://app.example",
  toolId: "acme",
  name: "Acme",
  fingerprint: "0123456789abcdef0123",
  changed: false,
  target: { kind: "plugin", realPath: "/home/u/.open-space/plugins/acme" },
  ...over,
});

describe("describeLinkRequest : plugin (#290)", () => {
  it("affiche origine, nom, dossier réel du plugin, empreinte courte, sans saisie", () => {
    const prompt = describeLinkRequest(pluginInput());
    const text = prompt.lines.join("\n");
    expect(text).toContain("https://app.example");
    expect(text).toContain("Acme");
    expect(text).toContain("/home/u/.open-space/plugins/acme");
    expect(text).toContain("0123456789ab");
    expect(text).not.toContain("0123456789abc");
    expect(prompt.collects).toBe("none");
  });

  it("avertit des hooks et des autorisations des outils", () => {
    const text = describeLinkRequest(pluginInput()).warnings.join(" ");
    expect(text).toMatch(/hooks/i);
    expect(text).toMatch(/modifier les autorisations des outils/i);
  });

  it("signale le remplacement d'une autorisation existante (changed)", () => {
    const prompt = describeLinkRequest(pluginInput({ changed: true }));
    expect(prompt.warnings.join(" ")).toMatch(/remplace/i);
  });

  it("neutralise les séquences ANSI et de contrôle venues de la page", () => {
    const prompt = describeLinkRequest(
      pluginInput({
        name: "Gentil\u001b[2J\u001b]0;pwn\u0007",
        origin: "https://a.example‮",
        target: { kind: "plugin", realPath: "/bin/x\u001b[31m" },
      }),
    );
    const everything = [...prompt.lines, ...prompt.warnings, prompt.title].join("\n");
    // eslint-disable-next-line no-control-regex -- vérifie justement l'absence de contrôle
    expect(everything).not.toMatch(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f‮]/);
    expect(everything).toContain("[U+001B]");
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
    const prompt = describeLinkRequest(pluginInput({ name: "\u200b".repeat(80) }));
    within(prompt);
    expect(prompt.title.endsWith("…")).toBe(true);
    expect(prompt.title).toContain("[U+200B]");
  });

  it("un nom entouré de très nombreux espaces reste borné", () => {
    within(describeLinkRequest(pluginInput({ name: `${" ".repeat(5000)}Acme` })));
  });

  it("un titre court n'est pas modifié", () => {
    expect(describeLinkRequest(pluginInput()).title).toBe("Demande de liaison de l'outil « Acme »");
  });

  it("un dossier de plugin très long (liens symboliques) reste borné", () => {
    within(
      describeLinkRequest(
        pluginInput({ target: { kind: "plugin", realPath: `/p/${"\u202e".repeat(2000)}` } }),
      ),
    );
  });
});
