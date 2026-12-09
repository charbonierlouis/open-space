import { describe, expect, it } from "vitest";
import type { LinkOutcome } from "../application/pair-with-link";
import { APP_ENTRY_HREF, linkComputerView, type LinkComputerStage } from "./link-computer-view";

const STAGES: LinkComputerStage[] = [
  "pending",
  "paired",
  "expired_or_used",
  "too_many_attempts",
  "bridge_unreachable",
  "protocol_mismatch",
  "app_outdated",
  "interrupted",
  "incomplete",
];

const RETRY_HINT =
  "Réessayez depuis l'application : cliquez sur « Ouvrir Open Space » dans la barre de menus.";

describe("linkComputerView : libellés de la page /relier", () => {
  it.each([
    ["expired_or_used", "Ce lien a expiré ou a déjà servi.", true],
    ["too_many_attempts", "Trop d'essais : patientez puis réessayez depuis l'application.", true],
    [
      "bridge_unreachable",
      "Open Space ne tourne pas sur cet ordinateur. Lancez l'application, puis « Ouvrir Open Space ».",
      false,
    ],
    [
      "protocol_mismatch",
      "Une mise à jour de l'assistant est nécessaire : mettez à jour l'application Open Space.",
      false,
    ],
    ["app_outdated", "Cette page n'est plus à jour : rechargez-la, puis réessayez.", false],
    ["interrupted", "Liaison perdue pendant la connexion : réessayez depuis l'application.", false],
    ["incomplete", "Lien incomplet.", false],
  ] as const satisfies readonly (readonly [LinkOutcome, string, boolean])[])(
    "%s : message du tableau de conception",
    (stage, message, offersCode) => {
      const view = linkComputerView(stage);
      expect(view.message).toBe(message);
      expect(view.tone).toBe("problem");
      expect(view.action === "enter-code").toBe(offersCode);
    },
  );

  it("code expiré ou déjà utilisé : consigne de réessai et bouton « Saisir un code »", () => {
    const view = linkComputerView("expired_or_used");
    expect(view.hint).toBe(RETRY_HINT);
    expect(view.action).toBe("enter-code");
    expect(view.actionLabel).toBe("Saisir un code");
  });

  it("trop d'essais : même consigne et même bouton", () => {
    const view = linkComputerView("too_many_attempts");
    expect(view.hint).toBe(RETRY_HINT);
    expect(view.actionLabel).toBe("Saisir un code");
  });

  it("lien incomplet : bouton « Aller à Open Space »", () => {
    const view = linkComputerView("incomplete");
    expect(view.action).toBe("go-home");
    expect(view.actionLabel).toBe("Aller à Open Space");
  });

  it("bridge introuvable, versions différentes, liaison perdue : aucune action", () => {
    for (const stage of ["bridge_unreachable", "protocol_mismatch", "interrupted"] as const) {
      expect(linkComputerView(stage).action).toBe("none");
    }
  });

  it("en cours et réussi : ton neutre / positif, sans action", () => {
    expect(linkComputerView("pending")).toMatchObject({ tone: "pending", action: "none" });
    expect(linkComputerView("paired")).toMatchObject({ tone: "ok", action: "none" });
  });

  it("n'emploie jamais de jargon technique (token, bridge, port, appairage)", () => {
    for (const stage of STAGES) {
      const view = linkComputerView(stage);
      const text = [view.title, view.message, view.hint, view.actionLabel].join(" ");
      expect(text).not.toMatch(/\b(token|bridge|port|appairage)\b/i);
    }
  });

  it("l'entrée dans l'application passe par la connexion : sans session, `/` montrerait la landing page", () => {
    expect(APP_ENTRY_HREF).toBe("/connexion?redirect_url=%2F");
  });

  it("toute action proposée mène à APP_ENTRY_HREF", () => {
    for (const stage of STAGES) {
      const view = linkComputerView(stage);
      if (view.action !== "none") expect(view.actionHref).toBe(APP_ENTRY_HREF);
    }
  });
});
