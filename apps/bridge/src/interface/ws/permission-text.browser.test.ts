import { describe, expect, it } from "vitest";
import { permissionDetail, permissionTitleOf } from "./permission-text";

describe("permission.request — outils du navigateur (#120)", () => {
  const tool = (name: string) => `mcp__open_space_browser__${name}`;

  it("titres lisibles, avec la description de l'élément donnée par l'agent", () => {
    expect(permissionTitleOf(tool("click"), { ref: "e1", element: "Bouton Envoyer" }).value).toBe(
      "Navigateur : cliquer sur « Bouton Envoyer »",
    );
    expect(
      permissionTitleOf(tool("type"), { ref: "e2", element: "Champ nom", text: "x" }).value,
    ).toBe("Navigateur : saisir dans « Champ nom »");
    expect(permissionTitleOf(tool("navigate"), { url: "https://example.com/a" }).value).toBe(
      "Navigateur : ouvrir https://example.com/a",
    );
  });

  it("le titre d'une navigation montre l'URL affichable (sans secret ni identifiants)", () => {
    const title = permissionTitleOf(tool("navigate"), {
      url: "https://u:pw@example.com/a?token=SECRET#f",
    }).value;
    expect(title).toBe("Navigateur : ouvrir https://example.com/a?token=•••");
  });

  it("sans description : titre par défaut, sur une ligne et neutralisé", () => {
    expect(permissionTitleOf(tool("click"), { ref: "e1" }).value).toBe("Navigateur : cliquer");
    expect(permissionTitleOf(tool("click"), { ref: "e1", element: "a\nb‮" }).value).not.toMatch(
      /[\n‮]/,
    );
  });

  it("le détail est la raison (URL affichable comprise), pas l'URL brute de l'entrée", () => {
    const detail = permissionDetail(
      tool("navigate"),
      { url: "https://example.com/?token=SECRET" },
      "Domaine hors de la liste autorisée — page : https://example.com/?token=•••",
    );
    expect(detail?.value).toContain("Domaine hors de la liste autorisée");
    expect(detail?.value).not.toContain("SECRET");
  });

  it("le détail d'un clic est la raison fournie", () => {
    expect(
      permissionDetail(
        tool("click"),
        { ref: "e1" },
        "Envoi d'un formulaire — page : https://x.test/",
      )?.value,
    ).toBe("Envoi d'un formulaire — page : https://x.test/");
  });
});
