import { describe, expect, it } from "vitest";
import { describeBrowserInstall } from "./install-prompt";

describe("describeBrowserInstall", () => {
  const prompt = describeBrowserInstall({
    origin: "https://app.example",
    directory: "/home/u/.open-space/browsers",
  });

  it("annonce le téléchargement de Chromium, sa taille, son dossier et l'origine", () => {
    const text = prompt.lines.join("\n");
    expect(prompt.title).toMatch(/navigateur/i);
    expect(text).toContain("https://app.example");
    expect(text).toContain("Chromium");
    expect(text).toContain("150 Mo");
    expect(text).toContain("/home/u/.open-space/browsers");
  });

  it("ne demande aucune saisie secrète et pose une question de téléchargement", () => {
    expect(prompt.collects).toBe("none");
    expect(prompt.question).toContain("Télécharger");
    expect(prompt.question).toContain("non par défaut");
  });

  it("explique l'isolation du navigateur dans un avertissement", () => {
    expect(prompt.warnings.join("\n")).toMatch(/profil|isolé/i);
  });

  it("neutralise l'origine et le dossier (aucune séquence de contrôle dans le terminal)", () => {
    const hostile = describeBrowserInstall({
      origin: "https://a\u001b[2J.example",
      directory: "/x‮",
    });
    // eslint-disable-next-line no-control-regex -- vérification d'absence de contrôles
    expect(hostile.lines.join("\n")).not.toMatch(/[\u001b‮]/);
  });
});
