import { describe, expect, it } from "vitest";
import { downloadOffer } from "../domain/desktop-download";
import {
  DEVELOPER_LINK,
  downloadScreenView,
  waitingView,
  type DownloadScreenView,
} from "./download-screen-view";

describe("downloadScreenView : écran « Relier mon ordinateur » sans code", () => {
  it("propose le téléchargement du système détecté, les autres systèmes en liens", () => {
    const view = downloadScreenView(downloadOffer("windows"));
    expect(view.primary).toEqual({
      label: "Télécharger Open Space pour Windows",
      href: "/api/desktop/download?os=windows",
    });
    expect(view.others.map((link) => [link.label, link.href])).toEqual([
      ["Mac (puce Apple)", "/api/desktop/download?os=mac-arm64"],
      ["Mac (puce Intel)", "/api/desktop/download?os=mac-x64"],
      ["Linux", "/api/desktop/download?os=linux"],
    ]);
  });

  it("nomme « Mac » les deux architectures sur le bouton, et met l'autre en lien à côté", () => {
    const arm = downloadScreenView(downloadOffer("mac-arm64"));
    expect(arm.primary?.label).toBe("Télécharger Open Space pour Mac");
    expect(arm.primary?.href).toBe("/api/desktop/download?os=mac-arm64");
    expect(arm.others.map((link) => link.label)).toContain("Mac (puce Intel)");
    expect(arm.others.map((link) => link.label)).not.toContain("Mac (puce Apple)");
    expect(arm.primaryHint).toMatch(/puce Intel/);

    const intel = downloadScreenView(downloadOffer("mac-x64"));
    expect(intel.primary?.href).toBe("/api/desktop/download?os=mac-x64");
    expect(intel.others.map((link) => link.label)).toContain("Mac (puce Apple)");
  });

  it("n'ajoute pas d'indice de puce hors Mac", () => {
    expect(downloadScreenView(downloadOffer("linux")).primaryHint).toBe("");
  });

  it("laisse choisir quand le système est inconnu : aucun bouton principal", () => {
    const view = downloadScreenView(downloadOffer("unknown"));
    expect(view.primary).toBeNull();
    expect(view.others).toHaveLength(4);
    expect(view.othersTitle).toBe("Choisissez votre système");
  });

  it("n'offre aucun téléchargement sur mobile", () => {
    const view = downloadScreenView(downloadOffer("mobile"));
    expect(view.primary).toBeNull();
    expect(view.others).toEqual([]);
    expect(view.steps).toEqual([]);
    expect(view.notice).toBe("Ouvrez Open Space sur votre ordinateur.");
  });

  it("annonce les étapes : installer, puis ouvrir l'application qui ramène ici, relié", () => {
    const view = downloadScreenView(downloadOffer("windows"));
    expect(view.steps).toEqual([
      "Téléchargez et installez l'application.",
      "Ouvrez l'application, elle vous ramène ici, relié.",
    ]);
  });

  it("n'invite jamais à ouvrir un terminal ni ne parle de code", () => {
    const texts = (["windows", "mac-arm64", "linux", "unknown", "mobile"] as const).flatMap(
      (platform) => collectTexts(downloadScreenView(downloadOffer(platform))),
    );
    for (const text of texts) {
      expect(text).not.toMatch(
        /terminal|powershell|commande|ligne de commande|token|bridge|port\b|npm|pnpm|code/i,
      );
    }
  });
});

describe("waitingView : attente de l'application", () => {
  it("attend l'application tant qu'elle ne répond pas", () => {
    expect(waitingView(false)).toEqual({
      message: "En attente de l'application…",
      hint: "",
      tone: "pending",
    });
  });

  it("annonce l'application détectée et dit quoi faire si rien ne s'ouvre", () => {
    const view = waitingView(true);
    expect(view.tone).toBe("ok");
    expect(view.message).toBe("Application détectée : elle vous ramène ici, relié.");
    expect(view.hint).toMatch(/Ouvrir Open Space/);
  });
});

describe("lien « Je suis développeur »", () => {
  it("mène au parcours actuel, sur l'accueil où le guide de connexion s'ouvre", () => {
    expect(DEVELOPER_LINK).toEqual({ label: "Je suis développeur", href: "/" });
  });
});

function collectTexts(view: DownloadScreenView): string[] {
  return [
    view.title,
    view.notice,
    view.primaryHint,
    view.othersTitle,
    ...(view.primary ? [view.primary.label] : []),
    ...view.others.map((link) => link.label),
    ...view.steps,
  ];
}
