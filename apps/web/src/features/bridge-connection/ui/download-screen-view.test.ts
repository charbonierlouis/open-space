import { describe, expect, it } from "vitest";
import { downloadOffer } from "../domain/desktop-download";
import {
  DEVELOPER_LINK,
  downloadScreenView,
  shouldWatchForBridge,
  waitingView,
  type DownloadScreenView,
} from "./download-screen-view";

const URLS = {
  "mac-arm64": "https://dl.test/Open-Space-mac-arm64.dmg",
  "mac-x64": "https://dl.test/Open-Space-mac-x64.dmg",
  windows: "https://dl.test/Open-Space-Setup.exe",
  linux: "https://dl.test/Open-Space-linux-x86_64.AppImage",
} as const;

const viewOf = (platform: Parameters<typeof downloadOffer>[0]) =>
  downloadScreenView(downloadOffer(platform), URLS);

describe("downloadScreenView : écran « Relier mon ordinateur » sans code", () => {
  it("propose le téléchargement du système détecté, les autres systèmes en liens", () => {
    const view = viewOf("windows");
    expect(view.primary).toEqual({
      label: "Télécharger Open Space pour Windows",
      href: URLS.windows,
    });
    expect(view.others.map((link) => [link.label, link.href])).toEqual([
      ["Mac (puce Apple)", URLS["mac-arm64"]],
      ["Mac (puce Intel)", URLS["mac-x64"]],
      ["Linux", URLS.linux],
    ]);
  });

  it("nomme « Mac » les deux architectures sur le bouton, et met l'autre en lien à côté", () => {
    const arm = viewOf("mac-arm64");
    expect(arm.primary?.label).toBe("Télécharger Open Space pour Mac");
    expect(arm.primary?.href).toBe(URLS["mac-arm64"]);
    expect(arm.others.map((link) => link.label)).toContain("Mac (puce Intel)");
    expect(arm.others.map((link) => link.label)).not.toContain("Mac (puce Apple)");
    expect(arm.primaryHint).toMatch(/puce Intel/);

    const intel = viewOf("mac-x64");
    expect(intel.primary?.href).toBe(URLS["mac-x64"]);
    expect(intel.others.map((link) => link.label)).toContain("Mac (puce Apple)");
  });

  it("n'ajoute pas d'indice de puce hors Mac", () => {
    expect(viewOf("linux").primaryHint).toBe("");
  });

  it("laisse choisir quand le système est inconnu : aucun bouton principal", () => {
    const view = viewOf("unknown");
    expect(view.primary).toBeNull();
    expect(view.others).toHaveLength(4);
    expect(view.othersTitle).toBe("Choisissez votre système");
  });

  it("n'offre aucun téléchargement sur mobile", () => {
    const view = viewOf("mobile");
    expect(view.primary).toBeNull();
    expect(view.others).toEqual([]);
    expect(view.steps).toEqual([]);
    expect(view.notice).toBe("Ouvrez Open Space sur votre ordinateur.");
  });

  it("annonce les étapes : installer, puis ouvrir l'application qui ramène ici, relié", () => {
    const view = viewOf("windows");
    expect(view.steps).toEqual([
      "Téléchargez et installez l'application.",
      "Ouvrez l'application, elle vous ramène ici, relié.",
    ]);
  });

  it("n'invite jamais à ouvrir un terminal ni ne parle de code", () => {
    const texts = (["windows", "mac-arm64", "linux", "unknown", "mobile"] as const).flatMap(
      (platform) => collectTexts(viewOf(platform)),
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
    expect(waitingView("searching", "windows")).toEqual({
      message: "En attente de l'application…",
      hint: "",
      tone: "pending",
    });
  });

  it("annonce l'application détectée : Open Space s'ouvre relié dans un nouvel onglet", () => {
    const view = waitingView("detected", "linux");
    expect(view.tone).toBe("ok");
    expect(view.message).toBe(
      "Application détectée : Open Space s'ouvre relié dans un nouvel onglet.",
    );
  });

  it("indique où trouver « Ouvrir Open Space » selon le système", () => {
    expect(waitingView("detected", "mac-arm64").hint).toContain("barre de menus");
    expect(waitingView("detected", "mac-x64").hint).toContain("barre de menus");
    expect(waitingView("detected", "windows").hint).toContain("zone de notification");
    const linux = waitingView("detected", "linux").hint;
    expect(linux).toContain("Ouvrir Open Space");
    expect(linux).not.toMatch(/barre de menus|zone de notification/);
    expect(waitingView("detected", null).hint).toContain("Ouvrir Open Space");
  });

  it("confirme que l'ordinateur est relié dans l'autre onglet", () => {
    expect(waitingView("linked", "windows")).toEqual({
      message: "Ordinateur relié dans l'autre onglet d'Open Space. Vous pouvez fermer celui-ci.",
      hint: "",
      tone: "ok",
    });
  });
});

describe("shouldWatchForBridge : quand sonder l'application", () => {
  it("pas avant que l'offre soit connue", () => {
    expect(shouldWatchForBridge(null)).toBe(false);
  });

  it("pas sur mobile : l'application ne s'y installe pas", () => {
    expect(shouldWatchForBridge(downloadOffer("mobile"))).toBe(false);
  });

  it("oui sur ordinateur, système connu ou non", () => {
    expect(shouldWatchForBridge(downloadOffer("windows"))).toBe(true);
    expect(shouldWatchForBridge(downloadOffer("unknown"))).toBe(true);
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
