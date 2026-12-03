import { describe, expect, it } from "vitest";
import {
  RECRUITMENT_CATALOGUE,
  RECRUITMENT_CATEGORIES,
  findRecruitmentProfile,
} from "../domain/recruitment-catalogue";
import {
  PERMISSION_LEGEND,
  SAFETY_FOOTNOTE,
  SHOP_FILTERS,
  filterAnnouncement,
  capabilitiesTitle,
  permissionSections,
  filterCards,
  shopCards,
  showCreateCard,
  splitSections,
} from "./shop-view";

const cards = shopCards(RECRUITMENT_CATALOGUE);

describe("shopCards", () => {
  it("une carte par profil, avec prénom, métier grand public et description", () => {
    const profile = RECRUITMENT_CATALOGUE[0]!;
    expect(cards).toHaveLength(RECRUITMENT_CATALOGUE.length);
    expect(cards[0]).toMatchObject({
      id: profile.id,
      name: "Camille",
      jobTitle: "Développeuse de sites et d'applis",
      description: profile.description,
      category: "development",
      color: profile.draft.appearance.color,
      initial: "C",
    });
  });

  it("donne à l'avatar un fond pastel de la couleur du profil", () => {
    for (const card of cards) expect(card.avatarBackground).toMatch(/^#[0-9a-f]{6}$/);
    expect(cards[0]!.avatarBackground).not.toBe(cards[0]!.color);
  });

  it("liste ce qu'il sait faire, avec « vous demande avant » pour écrire et lancer des commandes", () => {
    expect(cards[0]!.capabilities).toEqual([
      { kind: "read", label: "Lit votre projet", asksFirst: false },
      { kind: "edit", label: "Modifie vos fichiers", asksFirst: true },
      { kind: "commands", label: "Lance des commandes", asksFirst: true },
    ]);
    const readOnly = shopCards([{ ...RECRUITMENT_CATALOGUE[2]!, expectedApprovalTools: [] }])[0]!;
    expect(readOnly.capabilities.every((capability) => !capability.asksFirst)).toBe(true);
  });

  it("libellés d'interface pour un profil qui demande avant : lire, modifier, lancer des commandes", () => {
    const profile = { ...findRecruitmentProfile("qa-tester")!, expectedApprovalTools: ["Bash"] };
    expect(shopCards([profile])[0]!.capabilities).toEqual([
      { kind: "read", label: "Lit votre projet", asksFirst: false },
      { kind: "commands", label: "Lance les tests", asksFirst: true },
    ]);
  });

  it("« Autres actions » (sur demande) pour un outil prévu hors des trois familles", () => {
    const base = RECRUITMENT_CATALOGUE[2]!;
    const card = shopCards([{ ...base, expectedApprovalTools: ["WebFetch"] }])[0]!;
    expect(card.capabilities).toContainEqual({
      kind: "other",
      label: "Autres actions",
      asksFirst: true,
    });
  });

  it("n'affiche pas « vous demande avant » pour ce que le profil fait sans demande", () => {
    const base = RECRUITMENT_CATALOGUE[0]!;
    const card = shopCards([
      {
        ...base,
        expectedApprovalTools: ["Edit"],
        draft: { ...base.draft, allowedTools: [...base.draft.allowedTools, "Edit"] },
      },
    ])[0]!;
    expect(card.capabilities.find((capability) => capability.kind === "edit")!.asksFirst).toBe(
      false,
    );
  });

  it("titre « Ce qu'elle sait faire » / « Ce qu'il sait faire » selon le profil", () => {
    expect(capabilitiesTitle("elle")).toBe("Ce qu'elle sait faire");
    expect(capabilitiesTitle("il")).toBe("Ce qu'il sait faire");
    expect(cards[0]!.capabilitiesTitle).toBe("Ce qu'elle sait faire");
    expect(cards[1]!.capabilitiesTitle).toBe("Ce qu'il sait faire");
  });

  it("garde la mise en garde honnête sur Bash, sous une forme courte, pour les profils qui le prévoient", () => {
    for (const [index, profile] of RECRUITMENT_CATALOGUE.entries()) {
      const plansBash = profile.expectedApprovalTools.includes("Bash");
      if (plansBash) {
        expect(cards[index]!.commandsNote).toBe(
          "Une commande approuvée s'exécute avec vos droits (bac à sable prévu : #33).",
        );
      } else {
        expect(cards[index]!.commandsNote).toBeNull();
      }
    }
  });
});

describe("filtres par métier", () => {
  it("propose Tous, Mes agents, Développement, Qualité, Rédaction dans cet ordre", () => {
    expect(SHOP_FILTERS.map((filter) => [filter.id, filter.label])).toEqual([
      ["all", "Tous"],
      ["mine", "Mes agents"],
      ["development", "Développement"],
      ["quality", "Qualité"],
      ["writing", "Rédaction"],
      ["leadership", "Direction"],
      ["product", "Produit"],
      ["content-creation", "Création de contenu"],
    ]);
  });

  it("couvre toutes les catégories du catalogue, sans doublon", () => {
    const ids = SHOP_FILTERS.map((filter) => filter.id).filter(
      (id) => id !== "all" && id !== "mine",
    );
    expect([...ids].sort()).toEqual([...RECRUITMENT_CATEGORIES].sort());
  });

  it("Tous garde toutes les cartes, une catégorie ne garde que la sienne", () => {
    expect(filterCards(cards, "all")).toEqual(cards);
    expect(filterCards(cards, "development").map((card) => card.name)).toEqual([
      "Camille",
      "Basile",
      "Hugo",
      "Nadia",
      "Diego",
      "Inès",
    ]);
    expect(filterCards(cards, "quality").map((card) => card.name)).toEqual([
      "Rose",
      "Quentin",
      "Sofia",
    ]);
    expect(filterCards(cards, "leadership").map((card) => card.name)).toEqual([
      "Margaux",
      "Arthur",
    ]);
    expect(filterCards(cards, "writing").map((card) => card.name)).toEqual(["Dorothée"]);
  });

  it("annonce le nombre d'agents affichés, au singulier comme au pluriel", () => {
    expect(filterAnnouncement(5)).toBe("5 agents affichés");
    expect(filterAnnouncement(1)).toBe("1 agent affiché");
    expect(filterAnnouncement(0)).toBe("Aucun agent dans cette catégorie");
  });

  it("affiche la tuile « Créer un agent » dans « Tous » et « Mes agents » seulement", () => {
    expect(showCreateCard("all")).toBe(true);
    expect(showCreateCard("mine")).toBe(true);
    expect(showCreateCard("quality")).toBe(false);
  });

  it("sépare « Mes agents » (créés par vous) du catalogue", () => {
    const mine = shopCards([
      {
        ...RECRUITMENT_CATALOGUE[0]!,
        id: "p1",
        category: "custom",
        createdByUser: true,
        pronoun: "neutre",
      },
    ]);
    const all = [...mine, ...cards];
    expect(mine[0]).toMatchObject({
      createdByUser: true,
      capabilitiesTitle: "Ce qu'il ou elle sait faire",
    });
    expect(cards.every((card) => !card.createdByUser)).toBe(true);
    expect(filterCards(all, "mine").map((card) => card.id)).toEqual(["p1"]);
    expect(filterCards(all, "development").map((card) => card.id)).not.toContain("p1");
    expect(splitSections(all, "all")).toEqual({ mine, catalogue: cards });
    expect(splitSections(all, "mine")).toEqual({ mine, catalogue: [] });
    expect(splitSections(all, "quality").mine).toEqual([]);
  });
});

describe("légendes", () => {
  it("explique l'icône « main » : l'agent demande la permission à chaque fois", () => {
    expect(PERMISSION_LEGEND).toBe("= l'agent vous demande la permission à chaque fois");
  });

  it("garde la légende honnête de #12 : tout outil hors lecture demande l'accord, droits de l'utilisateur", () => {
    expect(SAFETY_FOOTNOTE).toContain("Tout outil autre que la lecture demande votre accord");
    expect(SAFETY_FOOTNOTE).toContain("à chaque usage");
    expect(SAFETY_FOOTNOTE).toContain("vos droits");
    expect(SAFETY_FOOTNOTE).toContain("#33");
  });
});

describe("permissionSections : ce qui est fait sans demander, ce qui demande l'accord", () => {
  const card = (
    capabilities: readonly ("read" | "edit" | "commands")[],
    pronoun: "il" | "elle" | "neutre",
  ) =>
    permissionSections(
      shopCards([
        {
          ...RECRUITMENT_CATALOGUE[0]!,
          pronoun,
          draft: {
            ...RECRUITMENT_CATALOGUE[0]!.draft,
            allowedTools: capabilities.includes("read") ? ["Read"] : [],
          },
          expectedApprovalTools: [
            ...(capabilities.includes("edit") ? ["Edit"] : []),
            ...(capabilities.includes("commands") ? ["Bash"] : []),
          ],
        },
      ])[0]!.capabilities,
      pronoun,
    );

  it("la lecture est faite sans demander, le reste est demandé avant", () => {
    const sections = card(["read", "edit"], "neutre");
    expect(sections.free).toEqual({
      title: "Ce qu'il ou elle fait sans vous demander",
      labels: ["Lit votre projet"],
    });
    expect(sections.ask).toEqual({
      title: "Ce qu'il ou elle vous demandera avant de faire",
      labels: ["Modifie vos fichiers"],
    });
  });

  it("une capacité décochée n'apparaît nulle part, jamais comme interdite", () => {
    const sections = card(["read"], "elle");
    expect(sections.ask).toBeNull();
    expect(sections.free?.title).toBe("Ce qu'elle fait sans vous demander");
    expect(JSON.stringify(sections)).not.toMatch(/interdit|ne peut pas|ne fait pas/i);
  });

  it("sans lecture, seule la section « demandera avant » existe", () => {
    const sections = card(["edit"], "il");
    expect(sections.free).toBeNull();
    expect(sections.ask?.title).toBe("Ce qu'il vous demandera avant de faire");
  });

  it("promet toujours l'accord pour toute autre action", () => {
    expect(card(["read"], "il").closing).toBe(
      "Pour toute autre action, il ou elle vous demandera toujours votre accord.",
    );
  });
});

describe("onglets de la boutique (#75)", () => {
  it("Agents puis Workflows, Agents d'abord", async () => {
    const { SHOP_TABS, INITIAL_SHOP_TAB } = await import("./shop-view");
    expect(SHOP_TABS).toEqual([
      { id: "agents", label: "Agents" },
      { id: "workflows", label: "Workflows" },
    ]);
    expect(INITIAL_SHOP_TAB).toBe("agents");
  });
});
