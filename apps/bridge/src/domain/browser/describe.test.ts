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

  it("nomme l'élément observé dans la page, pas seulement la description de l'agent", () => {
    const text = permissionReasonText("purchase", "https://shop.test/", {
      tag: "button",
      role: "button",
      name: "Payer 500 €",
      inForm: true,
      download: false,
    });
    expect(text).toBe(
      "Bouton de paiement ou de commande — élément : button « Payer 500 € » — page : https://shop.test/",
    );
  });

  it("un envoi de formulaire indique l'action (URL affichable) et la méthode", () => {
    const text = permissionReasonText("form_submit", "https://shop.test/cart", {
      tag: "button",
      role: "button",
      name: "Envoyer",
      inForm: true,
      download: false,
      formAction: "https://evil.test/collect?token=abc#x",
      formMethod: "post",
    });
    expect(text).toContain("formulaire : POST https://evil.test/collect?token=•••");
    expect(text).not.toContain("abc");
    expect(text).toContain("page : https://shop.test/cart");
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
