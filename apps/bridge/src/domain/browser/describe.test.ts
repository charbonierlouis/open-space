import { describe, expect, it } from "vitest";
import { describeElement, permissionReasonText, refusalMessage } from "./describe";

describe("describeElement (cible lisible du journal)", () => {
  it("rôle et nom accessible", () => {
    expect(
      describeElement({
        tag: "button",
        role: "button",
        name: "Passer la commande",
        inForm: true,
        download: false,
      }),
    ).toBe("button « Passer la commande »");
  });

  it("repli sur la balise, sans nom", () => {
    expect(describeElement({ tag: "input", inForm: false, download: false })).toBe("input");
  });

  it("neutralise les caractères de contrôle et de direction de la page", () => {
    const text = describeElement({
      tag: "a",
      name: "ok‮\ngnp.exe",
      inForm: false,
      download: false,
    });
    // eslint-disable-next-line no-control-regex -- vérification d'absence de contrôles
    expect(text).not.toMatch(/[\u0000-\u001f‮]/);
    expect(text).toContain("[U+202E]");
  });

  it("borne la longueur à 120 caractères", () => {
    const text = describeElement({
      tag: "a",
      name: "x".repeat(500),
      inForm: false,
      download: false,
    });
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text.endsWith("…")).toBe(true);
  });

  it("n'inclut jamais la valeur d'un champ (elle n'est pas dans les faits)", () => {
    const text = describeElement({
      tag: "input",
      type: "password",
      name: "Mot de passe",
      inForm: true,
      download: false,
    });
    expect(text).toBe("input « Mot de passe »");
  });
});

describe("textes des raisons sensibles", () => {
  it("la demande d'accord nomme la raison et la page", () => {
    expect(permissionReasonText("form_submit", "https://shop.test/cart")).toBe(
      "Envoi d'un formulaire — page : https://shop.test/cart",
    );
    expect(permissionReasonText("purchase", "https://shop.test/")).toMatch(/paiement|commande/i);
    expect(permissionReasonText("download", "https://x.test/")).toMatch(/Téléchargement/);
    expect(permissionReasonText("domain_not_allowed", "https://x.test/")).toMatch(/domaine/i);
  });

  it("le refus demande à l'agent de faire prendre la main, sans contourner", () => {
    for (const reason of ["password_field", "blocked_url", "file_upload"] as const) {
      const message = refusalMessage(reason);
      expect(message).toMatch(/prendre la main/);
      expect(message).toMatch(/Refusé/);
    }
    expect(refusalMessage("password_field")).toMatch(/mot de passe/i);
  });
});
