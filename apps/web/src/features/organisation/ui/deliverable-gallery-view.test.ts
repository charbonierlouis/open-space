import { describe, expect, it } from "vitest";
import type { TaskDeliverable } from "../domain/deliverable";
import {
  deliverableCard,
  deliverableChips,
  deliverablesHeading,
  filtersOf,
  galleryEmptyText,
  KIND_FILTERS,
  kindLabel,
  mergePage,
  relativeAge,
} from "./deliverable-gallery-view";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.UTC(2026, 11, 4, 12, 0);

const deliverable = (override: Partial<TaskDeliverable> = {}): TaskDeliverable => ({
  id: "d1",
  taskId: "t1",
  agentId: "a1",
  officeId: "o1",
  workingDirectory: "/work/site",
  path: "docs/plan.md",
  kind: "markdown",
  title: "Plan de la refonte",
  bytes: 2048,
  origin: "created",
  createdAt: NOW - 5 * MINUTE,
  ...override,
});

describe("relativeAge", () => {
  it("à l'instant, minutes, heures, hier, jours, puis la date", () => {
    expect(relativeAge(NOW - 10_000, NOW)).toBe("à l'instant");
    expect(relativeAge(NOW - 5 * MINUTE, NOW)).toBe("il y a 5 min");
    expect(relativeAge(NOW - 3 * HOUR, NOW)).toBe("il y a 3 h");
    expect(relativeAge(NOW - 30 * HOUR, NOW)).toBe("hier");
    expect(relativeAge(NOW - 4 * 24 * HOUR, NOW)).toBe("il y a 4 j");
    expect(relativeAge(NOW - 40 * 24 * HOUR, NOW)).toBe("il y a plus d'un mois");
  });

  it("une date dans le futur (horloges décalées) : à l'instant", () => {
    expect(relativeAge(NOW + HOUR, NOW)).toBe("à l'instant");
  });
});

describe("kindLabel et filtres de type", () => {
  it("un libellé par type", () => {
    expect(kindLabel("html")).toBe("Page web");
    expect(kindLabel("markdown")).toBe("Document");
    expect(kindLabel("mermaid")).toBe("Schéma");
    expect(kindLabel("subtitles")).toBe("Sous-titres");
    expect(kindLabel("other")).toBe("Fichier");
    expect(kindLabel("document")).toBe("Document Word");
    expect(kindLabel("spreadsheet")).toBe("Classeur Excel");
    expect(kindLabel("presentation")).toBe("Présentation");
    expect(kindLabel("notebook")).toBe("Notebook");
    expect(kindLabel("audio")).toBe("Audio");
    expect(kindLabel("video")).toBe("Vidéo");
  });

  it("le filtre commence par « Tous les types » puis liste chaque type, « Fichier » compris", () => {
    expect(KIND_FILTERS[0]).toEqual({ value: "", label: "Tous les types" });
    expect(KIND_FILTERS.map((f) => f.value)).toContain("other");
    expect(new Set(KIND_FILTERS.map((f) => f.value)).size).toBe(KIND_FILTERS.length);
  });
});

describe("deliverableCard", () => {
  it("titre, type, taille, agent, bureau et ancienneté", () => {
    expect(
      deliverableCard(deliverable(), {
        agentName: "Rose",
        officeName: "Bureau Web",
        now: NOW,
      }),
    ).toEqual({
      id: "d1",
      title: "Plan de la refonte",
      path: "docs/plan.md",
      kind: "markdown",
      kindLabel: "Document",
      sizeLabel: "2 Ko",
      meta: "Rose · Bureau Web · il y a 5 min",
    });
  });

  it("agent congédié ou bureau inconnu : omis sans trou", () => {
    expect(
      deliverableCard(deliverable(), { agentName: null, officeName: null, now: NOW }).meta,
    ).toBe("il y a 5 min");
    expect(
      deliverableCard(deliverable(), { agentName: "Rose", officeName: null, now: NOW }).meta,
    ).toBe("Rose · il y a 5 min");
  });
});

describe("puces « Livrables · N »", () => {
  it("l'intitulé compte les livrables", () => {
    expect(deliverablesHeading(2)).toBe("Livrables · 2");
    expect(deliverablesHeading(1)).toBe("Livrables · 1");
  });

  it("chaque puce nomme le livrable et son type pour les lecteurs d'écran", () => {
    expect(
      deliverableChips([deliverable(), deliverable({ id: "d2", title: "Maquette", kind: "html" })]),
    ).toEqual([
      {
        id: "d1",
        label: "Plan de la refonte",
        kind: "markdown",
        description: "Ouvrir le livrable « Plan de la refonte » (Document)",
      },
      {
        id: "d2",
        label: "Maquette",
        kind: "html",
        description: "Ouvrir le livrable « Maquette » (Page web)",
      },
    ]);
  });
});

describe("filtersOf : formulaire de la galerie -> filtres de l'API", () => {
  it("n'envoie que ce qui est renseigné, texte rogné", () => {
    expect(filtersOf({ officeId: "", kind: "", q: "  " })).toEqual({});
    expect(filtersOf({ officeId: "o1", kind: "html", q: " plan " })).toEqual({
      officeId: "o1",
      kind: "html",
      q: "plan",
    });
  });
});

describe("galleryEmptyText", () => {
  it("sans filtre : aucun livrable encore ; avec filtre : aucun résultat", () => {
    expect(galleryEmptyText({})).toBe(
      "Aucun livrable pour le moment. Les fichiers créés par vos agents apparaîtront ici.",
    );
    expect(galleryEmptyText({ q: "x" })).toBe("Aucun livrable ne correspond à ces filtres.");
    expect(galleryEmptyText({ kind: "pdf" })).toBe("Aucun livrable ne correspond à ces filtres.");
  });
});

describe("mergePage : pagination « Voir plus »", () => {
  const a = deliverable({ id: "a" });
  const b = deliverable({ id: "b" });
  const c = deliverable({ id: "c" });

  it("premier décalage : remplace", () => {
    expect(mergePage([a], [b, c], 0)).toEqual([b, c]);
  });

  it("page suivante : ajoute à la suite, sans doublon", () => {
    expect(mergePage([a, b], [b, c], 2)).toEqual([a, b, c]);
  });
});
