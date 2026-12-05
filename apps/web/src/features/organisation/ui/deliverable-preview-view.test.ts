import { DELIVERABLE_KINDS, MAX_DELIVERABLE_READ_BYTES } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  EMPTY_LOAD,
  formatBytes,
  previewView,
  rendererFor,
  revealFailureMessage,
  type DeliverableLoad,
  type PreviewView,
} from "./deliverable-preview-view";

const file = (kind: "markdown" | "html" = "markdown"): DeliverableLoad => ({
  status: "ready",
  file: { kind, mime: "text/plain", data: new Uint8Array(1) },
});

const view = (
  load: DeliverableLoad,
  override: {
    kind?: (typeof DELIVERABLE_KINDS)[number];
    path?: string;
    bytes?: number;
    linked?: boolean;
  } = {},
): PreviewView =>
  previewView({
    deliverable: {
      kind: override.kind ?? "markdown",
      path: override.path ?? "docs/plan.md",
      bytes: override.bytes ?? 1200,
    },
    linked: override.linked ?? true,
    load,
  });

describe("rendererFor : le rendu choisi selon le type", () => {
  it.each([
    ["html", "html"],
    ["markdown", "markdown"],
    ["mermaid", "mermaid"],
    ["image", "image"],
    ["csv", "csv"],
    ["subtitles", "subtitles"],
    ["pdf", "pdf"],
    ["json", "json"],
    ["code", "code"],
    ["text", "text"],
    ["other", "download"],
  ] as const)("%s -> %s", (kind, renderer) => {
    expect(rendererFor(kind)).toBe(renderer);
  });

  it("tous les types connus ont un rendu", () => {
    for (const kind of DELIVERABLE_KINDS) expect(rendererFor(kind)).toBeTruthy();
  });
});

describe("formatBytes", () => {
  it("octets, Ko et Mio, avec la virgule française", () => {
    expect(formatBytes(0)).toBe("0 o");
    expect(formatBytes(850)).toBe("850 o");
    expect(formatBytes(2048)).toBe("2 Ko");
    expect(formatBytes(1536)).toBe("1,5 Ko");
    expect(formatBytes(25 * 1024 * 1024)).toBe("25 Mio");
    expect(formatBytes(Math.round(1.5 * 1024 * 1024))).toBe("1,5 Mio");
  });
});

describe("previewView : états de l'aperçu", () => {
  it("ordinateur non relié : invite à le relier, sans proposer de relancer", () => {
    expect(view(EMPTY_LOAD, { linked: false })).toMatchObject({
      type: "message",
      title: "Reliez votre ordinateur pour afficher ce livrable",
      canRetry: false,
      canReveal: false,
    });
  });

  it("le contenu reste sur l'ordinateur : le message le dit", () => {
    const shown = view(EMPTY_LOAD, { linked: false });
    expect(shown.type === "message" && shown.text).toContain("sur votre ordinateur");
  });

  it("relié, pas encore lu ou en cours : chargement", () => {
    expect(view({ status: "idle" })).toEqual({ type: "loading", label: "Chargement du livrable…" });
    expect(view({ status: "loading" })).toEqual({
      type: "loading",
      label: "Chargement du livrable…",
    });
  });

  it("lu : le rendu du type", () => {
    expect(view(file("html"), { kind: "html", path: "a.html" })).toEqual({
      type: "content",
      renderer: "html",
    });
    expect(view(file(), { kind: "mermaid", path: "a.mmd" })).toMatchObject({ renderer: "mermaid" });
  });

  it("type « autre » : fiche « Télécharger » sans rien lire", () => {
    expect(view({ status: "idle" }, { kind: "other", path: "a.zip" })).toEqual({
      type: "content",
      renderer: "download",
    });
  });

  it("type « autre » sans ordinateur relié : il faut le relier pour télécharger", () => {
    expect(view({ status: "idle" }, { kind: "other", path: "a.zip", linked: false })).toMatchObject(
      { type: "message", title: "Reliez votre ordinateur pour afficher ce livrable" },
    );
  });

  describe("trop gros", () => {
    const bytes = 25 * 1024 * 1024;

    it("taille connue avant lecture : dit la taille et la limite, propose le dossier", () => {
      expect(view({ status: "idle" }, { bytes })).toMatchObject({
        type: "message",
        title: "Livrable trop gros pour l'aperçu",
        text: "Ce livrable fait 25 Mio : l'aperçu est limité à 20 Mio. Ouvrez-le depuis votre dossier.",
        canReveal: true,
        canRetry: false,
      });
    });

    it("la limite exacte reste affichable", () => {
      expect(view({ status: "idle" }, { bytes: MAX_DELIVERABLE_READ_BYTES })).toEqual({
        type: "loading",
        label: "Chargement du livrable…",
      });
    });

    it("trop gros sans ordinateur relié : même constat, sans proposer le dossier", () => {
      expect(view(EMPTY_LOAD, { bytes, linked: false })).toMatchObject({
        title: "Livrable trop gros pour l'aperçu",
        canReveal: false,
      });
    });

    it("refus du bridge avec la taille réelle", () => {
      const result = view(
        { status: "failed", reason: "too_large", bytes: 30 * 1024 * 1024 },
        { bytes: 100 },
      );
      expect(result).toMatchObject({
        title: "Livrable trop gros pour l'aperçu",
        text: expect.stringContaining("30 Mio"),
      });
    });

    it("refus du bridge sans taille : message sans chiffre", () => {
      const result = view({ status: "failed", reason: "too_large" }, { bytes: 100 });
      expect(result.type === "message" && result.text).toBe(
        "Ce livrable dépasse la limite de 20 Mio de l'aperçu. Ouvrez-le depuis votre dossier.",
      );
    });
  });

  describe("fichier sensible", () => {
    it("n'est jamais lu : message, ni relance ni dossier", () => {
      expect(view({ status: "idle" }, { path: "config/.env", kind: "other" })).toMatchObject({
        type: "message",
        title: "Fichier sensible",
        canRetry: false,
        canReveal: false,
      });
    });

    it("refus du bridge", () => {
      expect(view({ status: "failed", reason: "sensitive" })).toMatchObject({
        title: "Fichier sensible",
      });
    });
  });

  describe("échecs de lecture, un message clair par raison", () => {
    const reasons = [
      ["not_found", "Fichier introuvable", false, false],
      ["outside_project", "Fichier hors du projet", false, false],
      ["not_a_file", "Fichier illisible", true, true],
      ["unreadable", "Fichier illisible", true, true],
      ["invalid_request", "Fichier illisible", true, true],
      ["timeout", "L'ordinateur n'a pas répondu", true, true],
      ["corrupted", "Contenu incomplet", true, true],
      ["superseded", "Lecture interrompue", true, true],
    ] as const;
    it.each(reasons)("%s", (reason, title, canRetry, canReveal) => {
      expect(view({ status: "failed", reason })).toMatchObject({
        type: "message",
        tone: "error",
        title,
        canRetry,
        canReveal,
      });
    });

    it("perte du lien pendant la lecture : même invite que sans ordinateur", () => {
      expect(view({ status: "failed", reason: "not_linked" })).toMatchObject({
        title: "Reliez votre ordinateur pour afficher ce livrable",
        canRetry: false,
      });
    });

    it("introuvable : explique que le fichier a pu être déplacé", () => {
      const result = view({ status: "failed", reason: "not_found" });
      expect(result.type === "message" && result.text).toContain("déplacé ou supprimé");
    });
  });
});

describe("revealFailureMessage", () => {
  it("un message par raison", () => {
    expect(revealFailureMessage("not_linked")).toBe(
      "Reliez votre ordinateur pour ouvrir le dossier.",
    );
    expect(revealFailureMessage("reveal_unavailable")).toBe(
      "Cet ordinateur ne permet pas d'ouvrir le dossier depuis Open Space.",
    );
    expect(revealFailureMessage("not_found")).toBe(
      "Ce fichier est introuvable : impossible d'ouvrir son dossier.",
    );
    expect(revealFailureMessage("timeout")).toBe("L'ordinateur n'a pas répondu. Réessayez.");
    expect(revealFailureMessage("unreadable")).toBe(
      "Impossible d'ouvrir le dossier de ce livrable.",
    );
  });
});
