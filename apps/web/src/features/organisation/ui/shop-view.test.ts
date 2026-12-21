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
  hiredProfileIds,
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
      role: "Développeuse front-end",
      description: profile.description,
      category: "development",
      color: profile.draft.appearance.color,
      initial: "C",
    });
  });

  it("affiche pour chaque profil exactement le rôle qu'aura l'agent embauché (#263)", () => {
    for (const [index, profile] of RECRUITMENT_CATALOGUE.entries()) {
      expect(cards[index]!.role).toBe(profile.draft.role);
    }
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
    const readOnly = shopCards([{ ...RECRUITMENT_CATALOGUE[2]!, capabilities: ["read"] }])[0]!;
    expect(readOnly.capabilities.every((capability) => !capability.asksFirst)).toBe(true);
  });

  it("libellés d'interface pour un profil qui demande avant : lire, modifier, lancer des commandes", () => {
    const profile = {
      ...findRecruitmentProfile("qa-tester")!,
      capabilities: ["read", "commands"] as const,
    };
    expect(shopCards([profile])[0]!.capabilities).toEqual([
      { kind: "read", label: "Lit votre projet", asksFirst: false },
      { kind: "commands", label: "Lance des commandes (git, tests)", asksFirst: true },
    ]);
  });

  it("« Consulte des sites web » (sur demande) pour la capacité web", () => {
    const base = RECRUITMENT_CATALOGUE[2]!;
    const card = shopCards([{ ...base, capabilities: ["read", "web"] }])[0]!;
    expect(card.capabilities).toContainEqual({
      kind: "web",
      label: "Consulte des sites web",
      asksFirst: true,
    });
  });

  it("liste, avec « Jamais », ce que le profil n'a pas coché (#69)", () => {
    expect(cards[0]!.permissions.never?.labels).toEqual(["Consulter des sites web"]);
    const reviewer = cards.find((card) => card.id === "reviewer")!;
    expect(reviewer.permissions.never?.labels).toEqual([
      "Modifier vos fichiers",
      "Consulter des sites web",
    ]);
    const all = shopCards([
      { ...RECRUITMENT_CATALOGUE[0]!, capabilities: ["read", "edit", "web", "commands"] },
    ])[0]!;
    expect(all.permissions.never).toBeNull();
  });

  it("le relecteur (commandes sans modification) ne « lance pas les tests » : libellé exact", () => {
    const reviewer = cards.find((card) => card.id === "reviewer")!;
    const commands = reviewer.capabilities.find((capability) => capability.kind === "commands");
    expect(commands?.label).toBe("Lance des commandes (git, tests)");
  });

  it("titre « Ce qu'elle sait faire » / « Ce qu'il sait faire » selon le profil", () => {
    expect(capabilitiesTitle("elle")).toBe("Ce qu'elle sait faire");
    expect(capabilitiesTitle("il")).toBe("Ce qu'il sait faire");
    expect(cards[0]!.capabilitiesTitle).toBe("Ce qu'elle sait faire");
    expect(cards[1]!.capabilitiesTitle).toBe("Ce qu'il sait faire");
  });

  it("garde la mise en garde honnête sur Bash, sous une forme courte, pour les profils qui le prévoient", () => {
    for (const [index, profile] of RECRUITMENT_CATALOGUE.entries()) {
      const plansBash = profile.capabilities.includes("commands");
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
    expect(SAFETY_FOOTNOTE).toContain("refusé d'office");
    expect(SAFETY_FOOTNOTE).toContain("à chaque usage");
    expect(SAFETY_FOOTNOTE).toContain("vos droits");
    expect(SAFETY_FOOTNOTE).toContain("#33");
  });

  it("ne promet pas le refus d'office aux agents embauchés avant les permissions", () => {
    expect(SAFETY_FOOTNOTE).toContain("embauché avant les permissions n'est pas restreint");
    expect(SAFETY_FOOTNOTE).toContain("Mon équipe");
  });
});

describe("permissionSections : sans demander, avant de faire, jamais", () => {
  const sectionsOf = (
    capabilities: readonly ("read" | "edit" | "web" | "commands")[],
    pronoun: "il" | "elle" | "neutre",
  ) => {
    const profile = { ...RECRUITMENT_CATALOGUE[0]!, pronoun, capabilities };
    return permissionSections(shopCards([profile])[0]!.capabilities, pronoun);
  };

  it("la lecture est faite sans demander, le reste est demandé avant", () => {
    const sections = sectionsOf(["read", "edit"], "neutre");
    expect(sections.free).toEqual({
      title: "Ce qu'il ou elle fait sans vous demander",
      labels: ["Lit votre projet"],
    });
    expect(sections.ask).toEqual({
      title: "Ce qu'il ou elle vous demandera avant de faire",
      labels: ["Modifie vos fichiers"],
    });
  });

  it("une capacité décochée apparaît sous « jamais », en toutes lettres", () => {
    const sections = sectionsOf(["read"], "elle");
    expect(sections.ask).toBeNull();
    expect(sections.free?.title).toBe("Ce qu'elle fait sans vous demander");
    expect(sections.never).toEqual({
      title: "Ce qu'elle ne fera jamais",
      labels: ["Modifier vos fichiers", "Consulter des sites web", "Lancer des commandes"],
    });
  });

  it("tout coché : aucune section « jamais »", () => {
    expect(sectionsOf(["read", "edit", "web", "commands"], "il").never).toBeNull();
  });

  it("sans lecture, la lecture est « jamais » et seule la section « demandera avant » existe", () => {
    const sections = sectionsOf(["edit"], "il");
    expect(sections.free).toBeNull();
    expect(sections.ask?.title).toBe("Ce qu'il vous demandera avant de faire");
    expect(sections.never?.labels).toContain("Lire vos fichiers");
  });

  it("ne promet plus l'accord pour toute autre action : le reste est refusé d'office", () => {
    const closing = sectionsOf(["read"], "il").closing;
    expect(closing).toContain(
      "Ce qu'il ou elle ne fera jamais est refusé d'office : aucune demande ne vous est posée.",
    );
    expect(closing).not.toMatch(/toute autre action/i);
  });

  it("les outils reliés (connecteurs) suivent leur propre accès : mentionné", () => {
    expect(sectionsOf(["read"], "il").closing).toContain("outils reliés");
  });

  it("avec les commandes cochées, « jamais » vaut sauf au travers d'une commande que vous approuvez", () => {
    const withCommands = sectionsOf(["read", "commands"], "il").closing;
    expect(withCommands).toContain("sauf au travers d'une commande que vous approuvez");
    expect(sectionsOf(["read"], "il").closing).not.toContain("commande que vous approuvez");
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

describe("shopCards : profil déjà embauché (#300)", () => {
  const [first, second] = RECRUITMENT_CATALOGUE;

  it("un profil embauché est signalé, non embauchable, avec la raison", () => {
    const [card, other] = shopCards([first!, second!], new Set([first!.id]));
    expect(card).toMatchObject({
      hired: true,
      hiredReason: "Camille est déjà dans votre équipe : un profil ne s'embauche qu'une fois.",
    });
    expect(other).toMatchObject({ hired: false, hiredReason: null });
  });

  it("après un renvoi (profil absent des agents), il redevient embauchable", () => {
    const [card] = shopCards([first!], new Set());
    expect(card).toMatchObject({ hired: false, hiredReason: null });
  });

  it("un profil jamais embauché reste embauchable, sans second argument", () => {
    expect(cards.every((card) => !card.hired && card.hiredReason === null)).toBe(true);
  });
});

describe("hiredProfileIds", () => {
  it("ne garde que les profils d'origine connus (les fiches libres sont ignorées)", () => {
    expect(hiredProfileIds([{ profileId: "a" }, { profileId: null }, { profileId: "a" }])).toEqual(
      new Set(["a"]),
    );
  });
});
