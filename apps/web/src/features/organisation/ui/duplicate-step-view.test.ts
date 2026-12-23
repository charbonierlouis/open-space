import { describe, expect, it } from "vitest";
import {
  agentFixture,
  customProfileFixture,
  officeFixture,
  toolFixture,
} from "../../../testing/organisation-fixtures";
import { AGENT_COLORS } from "../domain/agent-palette";
import { customProfileToRecruitment } from "../domain/custom-profile";
import {
  describeDuplicateFailure,
  duplicateButtonLabel,
  duplicateButtonShortLabel,
  duplicateNameState,
  duplicateStepTitle,
  duplicationColor,
  duplicationLabels,
  duplicationOffers,
  duplicationRights,
  duplicationTools,
  proposedName,
  sameColorWarning,
  toolsUnavailableCopyNote,
} from "./duplicate-step-view";

const rose = agentFixture({
  id: "src",
  name: "Rose",
  profileId: "reviewer",
  officeId: "a",
  requestableTools: ["Bash"],
});

describe("offres de duplication des cartes « Déjà embauché » (#444)", () => {
  it("une offre par profil embauché, sur l'agent réel et son nom actuel", () => {
    const offers = duplicationOffers([rose, agentFixture({ id: "libre", profileId: null })]);
    expect([...offers]).toEqual([
      ["reviewer", { sourceId: "src", sourceName: "Rose", blockedReason: null }],
    ]);
  });

  it("source non restreinte : duplication bloquée avec sa raison", () => {
    const legacy = agentFixture({ id: "old", name: "Ada", profileId: "qa-tester" });
    expect(duplicationOffers([legacy]).get("qa-tester")?.blockedReason).toBe(
      "Restreignez d'abord Ada dans sa fiche.",
    );
  });
});

describe("nom et couleur de la copie (#444)", () => {
  const profiles = [customProfileToRecruitment(customProfileFixture({ name: "Adèle" }))];

  it("propose un prénom libre, ni d'un agent ni d'un profil (accents ignorés)", () => {
    const agents = [rose, agentFixture({ id: "x", name: "aicha" })];
    expect(proposedName({ agents, profiles, draw: 0 })).toBe("Alban");
  });

  it("liste épuisée : null", () => {
    const agents = [rose];
    const all = Array.from({ length: 200 }, (_, index) => index / 200).map((draw) =>
      proposedName({ agents, profiles, draw }),
    );
    const everyone = [...new Set(all)].map((name, index) =>
      agentFixture({ id: `n${index}`, name: name! }),
    );
    expect(proposedName({ agents: everyone, profiles, draw: 0.5 })).toBeNull();
  });

  it("préselectionne une couleur différente de celle de la source", () => {
    const source = agentFixture({ appearance: { color: AGENT_COLORS[0]! } });
    expect(duplicationColor(source, [source])).not.toBe(AGENT_COLORS[0]);
  });

  it("avertit quand la couleur choisie redevient celle de la source", () => {
    expect(sameColorWarning("#AABBCC", rose)).toBe(
      "Même couleur que Rose : vous risquez de les confondre.",
    );
    expect(sameColorWarning("#3b82f6", rose)).toBeNull();
  });
});

describe("état du champ Nom (#444)", () => {
  const base = { reserved: ["Inès"], proposal: "Alice", typed: null, rejected: null };

  it("préremplit la proposition tant que rien n'est saisi", () => {
    expect(duplicateNameState(base)).toEqual({
      value: "Alice",
      message: null,
      invalid: false,
      usable: true,
    });
  });

  it("nom pris, sans tenir compte de la casse, des accents ni des espaces", () => {
    expect(duplicateNameState({ ...base, typed: " ines " })).toMatchObject({
      message: "Ce nom est déjà pris.",
      invalid: true,
      usable: false,
    });
  });

  it("nom refusé par le serveur : signalé tant que la saisie le reprend", () => {
    expect(duplicateNameState({ ...base, typed: "Zoé", rejected: "zoe" }).message).toBe(
      "Ce nom est déjà pris.",
    );
    expect(duplicateNameState({ ...base, typed: "Zoée", rejected: "zoe" }).usable).toBe(true);
  });

  it("nom vide : champ requis", () => {
    expect(duplicateNameState({ ...base, typed: "  " })).toMatchObject({
      message: "Saisissez un nom pour la copie.",
      invalid: true,
      usable: false,
    });
  });

  it("plus de prénom : champ vide et invitation à saisir", () => {
    expect(duplicateNameState({ ...base, proposal: null })).toMatchObject({
      value: "",
      message: "Plus de prénom à proposer : saisissez-en un.",
      usable: false,
    });
  });

  it("proposition pas encore tirée (profils en cours de lecture) : ni message ni validation", () => {
    expect(duplicateNameState({ ...base, proposal: undefined })).toEqual({
      value: "",
      message: null,
      invalid: false,
      usable: false,
    });
  });
});

describe("outils de la copie (#444)", () => {
  const companyTools = [
    toolFixture({ id: "docs", name: "Documentation" }),
    toolFixture({ id: "web", name: "Navigateur" }),
    toolFixture({ id: "git", name: "Git" }),
  ];
  const home = officeFixture({ id: "a", name: "A" });
  const narrow = officeFixture({
    id: "b",
    name: "B",
    toolAccess: { mode: "explicit", toolIds: ["web"] },
  });
  const explicit = agentFixture({ toolAccess: { mode: "explicit", toolIds: ["docs", "web"] } });
  const view = (over: Partial<Parameters<typeof duplicationTools>[0]>) =>
    duplicationTools({
      companyTools,
      source: explicit,
      sourceOffice: home,
      targetOffice: home,
      override: null,
      ...over,
    });

  it("préremplit la sélection de la source", () => {
    expect(view({})).toEqual({
      offeredIds: ["docs", "web", "git"],
      access: { mode: "explicit", toolIds: ["docs", "web"] },
      notice: null,
    });
  });

  it("retire et nomme les outils que le bureau n'offre pas", () => {
    expect(view({ targetOffice: narrow })).toMatchObject({
      access: { mode: "explicit", toolIds: ["web"] },
      notice: expect.stringContaining("Documentation"),
    });
  });

  it("un seul outil retiré : accord au singulier", () => {
    expect(view({ targetOffice: narrow }).notice).toBe(
      "« B » n'offre pas : Documentation. La copie ne l'aura pas.",
    );
  });

  it("source héritée : la copie le reste, les outils absents du bureau sont nommés", () => {
    expect(view({ source: agentFixture(), targetOffice: narrow })).toMatchObject({
      access: { mode: "inherit" },
      notice: "« B » n'offre pas : Documentation, Git. La copie ne les aura pas.",
    });
  });

  it("le choix de l'utilisateur est réduit à ce que le bureau offre", () => {
    const override = { mode: "explicit", toolIds: ["docs", "web"] } as const;
    expect(view({ targetOffice: narrow, override }).access).toEqual({
      mode: "explicit",
      toolIds: ["web"],
    });
  });

  it("liste indisponible : le dire", () => {
    expect(toolsUnavailableCopyNote("Rose")).toBe(
      "La liste des outils n'est pas disponible : la copie recevra les outils de Rose que le bureau permet.",
    );
  });
});

describe("rappel des droits réels de la source (#444)", () => {
  it("un état écrit par capacité, les skills réglées et ce qui est automatique", () => {
    const source = agentFixture({
      name: "Rose",
      allowedTools: ["Read", "Grep", "Glob", "Edit", "Write"],
      requestableTools: ["Bash"],
      toolApproval: "ask_always",
      skillLevels: { deploy: "auto", review: "never" },
    });
    const rights = duplicationRights(source);
    expect(rights.rows.map((row) => `${row.label} : ${row.status}`)).toEqual([
      "Lire vos fichiers : Automatique",
      "Modifier vos fichiers : Automatique",
      "Consulter des sites web : Jamais",
      "Lancer des commandes : Vous demande avant",
    ]);
    expect(rights.skills).toEqual([
      { name: "deploy", status: "Automatique" },
      { name: "review", status: "Jamais" },
    ]);
    expect(rights.automatic).toBe(
      "La copie fera sans vous demander : Lire vos fichiers, Modifier vos fichiers, skill deploy.",
    );
  });

  it("rien d'automatique : pas de phrase", () => {
    const source = agentFixture({
      allowedTools: [],
      requestableTools: ["Bash"],
      toolApproval: "ask_always",
    });
    expect(duplicationRights(source).automatic).toBeNull();
  });
});

describe("libellés et échecs (#444)", () => {
  it("bureau, modèle et outils suivent le nom saisi, avec élision", () => {
    expect(duplicationLabels(" Alice ")).toEqual({
      office: "Bureau d'Alice",
      model: "Modèle Claude d'Alice",
      tools: "Outils d'Alice",
    });
    expect(duplicationLabels("Éléonore").office).toBe("Bureau d'Éléonore");
    expect(duplicationLabels("Hugo").tools).toBe("Outils d'Hugo");
    expect(duplicationLabels("Yasmine").tools).toBe("Outils de Yasmine");
    expect(duplicationLabels("Nina").office).toBe("Bureau de Nina");
    expect(duplicationLabels("  ").tools).toBe("Outils de la copie");
  });

  it("titre et bouton, version courte comprise", () => {
    expect(duplicateStepTitle("Rose")).toBe("Dupliquer Rose");
    expect(duplicateButtonLabel("Alice", "Studio", false)).toBe("Créer Alice dans « Studio »");
    expect(duplicateButtonShortLabel("Alice", "Studio", false)).toBe("Créer Alice · Studio");
    expect(duplicateButtonLabel("Alice", null, false)).toBe("Créer Alice");
    expect(duplicateButtonLabel(" ", "Studio", false)).toBe("Créer la copie");
    expect(duplicateButtonLabel("Alice", "Studio", true)).toBe("Création en cours…");
    expect(duplicateButtonShortLabel("Alice", null, true)).toBe("Création en cours…");
  });

  it("nom pris : sous le champ ; les autres refus dans l'étape", () => {
    const rejected = (code: string, message: string) =>
      describeDuplicateFailure({ kind: "rejected", code, message });
    expect(rejected("agent_name_taken", "Ce nom est déjà pris.")).toEqual({
      target: "name",
      message: "Ce nom est déjà pris.",
    });
    expect(rejected("not_found", "Cet agent n'existe plus.")).toEqual({
      target: "form",
      message: "Cet agent n'existe plus.",
    });
    expect(describeDuplicateFailure({ kind: "unavailable" }).message).toContain(
      "peut-être été créée",
    );
    expect(describeDuplicateFailure({ kind: "not_ready" }).message).toContain("réessayez");
  });
});
