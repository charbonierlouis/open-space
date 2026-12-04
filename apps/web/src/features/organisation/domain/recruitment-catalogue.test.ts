import { READ_ONLY_TOOLS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { hireAgent } from "./agent";
import { MODEL_CHOICES } from "./model-choice";
import { MAX_NAME_LENGTH } from "./entity";
import {
  RECRUITMENT_CATALOGUE,
  findRecruitmentProfile,
  profileCapabilities,
  profileTools,
  type RecruitmentProfile,
} from "./recruitment-catalogue";

const SEED_COLORS = ["#e76f51", "#2a9d8f", "#264653"];

describe("catalogue de recrutement", () => {
  it("propose les 24 profils prévus, dans l'ordre", () => {
    expect(RECRUITMENT_CATALOGUE.map((profile) => profile.draft.role)).toEqual([
      "Développeuse front-end",
      "Développeur back-end",
      "Code reviewer",
      "Testeur QA",
      "Rédactrice technique",
      "Head of Engineering",
      "Lead front-end",
      "Lead back-end",
      "Security code reviewer",
      "Ingénieur DevOps (CI/CD)",
      "Architecte logiciel",
      "Experte bases de données",
      "Head of Product",
      "Product Manager",
      "Product Owner",
      "Designer UX/UI",
      "Head of Content",
      "Veille et idées",
      "Scénariste format long",
      "Scénariste formats courts",
      "Packaging et référencement",
      "Community manager",
      "Assistant de montage",
      "Partenariats et sponsoring",
    ]);
  });

  it("donne à chaque profil un identifiant stable, unique et lisible", () => {
    const ids = RECRUITMENT_CATALOGUE.map((profile) => profile.id);
    expect(new Set(ids).size).toBe(24);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it.each(RECRUITMENT_CATALOGUE.map((profile) => [profile.id, profile] as const))(
    "le profil %s passe la validation du domaine, sans rien normaliser",
    (_id, profile) => {
      const hired = hireAgent({ id: "agent-1", now: 1 }, profile.draft, null);
      expect(hired.ok).toBe(true);
      if (!hired.ok) return;
      expect(hired.value).toMatchObject(profile.draft);
      expect(profile.draft.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH - " (99)".length);
    },
  );

  it("renseigne nom, rôle, description, prompt système, outils, modèle et couleur pour chaque profil", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.draft.name.trim()).not.toBe("");
      expect(profile.draft.role.trim()).not.toBe("");
      expect(profile.description.trim().length).toBeGreaterThan(20);
      expect(profile.draft.systemPrompt.trim().length).toBeGreaterThan(20);
      expect(profileTools(profile).length).toBeGreaterThan(0);
      expect(profile.draft.appearance.color).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("n'utilise que le modèle par défaut (aucun identifiant de modèle inventé)", () => {
    for (const profile of RECRUITMENT_CATALOGUE) expect(profile.draft.model).toBe("");
  });

  it("donne des noms et des couleurs distincts, et différents de ceux du seed", () => {
    const colors = RECRUITMENT_CATALOGUE.map((profile) => profile.draft.appearance.color);
    expect(new Set(colors).size).toBe(24);
    for (const color of colors) expect(SEED_COLORS).not.toContain(color);
    expect(new Set(RECRUITMENT_CATALOGUE.map((profile) => profile.draft.name)).size).toBe(24);
  });

  it("ne laisse aucun outil hors lecture seule en exécution automatique", () => {
    // `allowedTools` = outils exécutés SANS demande par le bridge : y mettre Edit, Write ou Bash
    // reviendrait à auto-approuver l'écriture, quelle que soit la politique.
    for (const profile of RECRUITMENT_CATALOGUE) {
      for (const tool of profile.draft.allowedTools) expect(READ_ONLY_TOOLS).toContain(tool);
    }
  });

  it("impose ask_always dès qu'un profil prévoit un outil hors lecture seule (Edit, Write, Bash…)", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      const beyondReading = profileTools(profile).some((tool) => !READ_ONLY_TOOLS.includes(tool));
      if (beyondReading) expect(profile.draft.toolApproval).toBe("ask_always");
    }
    const front = RECRUITMENT_CATALOGUE[0]!;
    expect(front.expectedApprovalTools).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
  });

  it("ne présente aucune restriction d'outils comme un plafond dans les descriptions", () => {
    // Le bridge n'a pas de liste blanche : un outil hors `allowedTools` s'exécute si l'utilisateur
    // approuve. La description d'une carte est une consigne donnée à l'agent, pas une garantie.
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.description).not.toMatch(/jamais|impossible|ne peut pas|lecture seule/i);
    }
    // Tournure naturelle, sans « Consigne : » : une demande faite à l'agent, pas une restriction.
    for (const profile of RECRUITMENT_CATALOGUE)
      expect(profile.description).not.toMatch(/Consigne/);
  });

  it("attribue les outils prévus à chaque profil", () => {
    const tools = (id: string) => profileTools(findRecruitmentProfile(id)!);
    expect(tools("reviewer")).toEqual([...READ_ONLY_TOOLS, "Bash"]);
    for (const id of ["frontend-developer", "backend-developer"]) {
      expect(tools(id)).toEqual(expect.arrayContaining(["Edit", "Write", "Bash"]));
    }
    // Le testeur écrit des tests (fichiers de test) et les lance.
    expect(tools("qa-tester")).toEqual(expect.arrayContaining(["Bash", "Write", "Edit"]));
    expect(tools("documentation-writer")).toEqual(
      expect.arrayContaining(["Edit", "Write", "Bash"]),
    );
    // Tout le monde peut lire le code.
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profileTools(profile)).toEqual(expect.arrayContaining([...READ_ONLY_TOOLS]));
    }
  });

  it("liste chaque outil une seule fois, lecture d'abord", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      const tools = profileTools(profile);
      expect(new Set(tools).size).toBe(tools.length);
      expect(tools.slice(0, READ_ONLY_TOOLS.length)).toEqual([...READ_ONLY_TOOLS]);
    }
  });

  it("retrouve un profil par son identifiant", () => {
    const profile = RECRUITMENT_CATALOGUE[2]!;
    expect(findRecruitmentProfile(profile.id)).toBe(profile);
    expect(findRecruitmentProfile("inconnu")).toBeUndefined();
  });
});

describe("métier grand public et catégorie (#45)", () => {
  const byId = (id: string) => findRecruitmentProfile(id)!;

  it("range chaque profil dans une catégorie du catalogue", () => {
    expect(RECRUITMENT_CATALOGUE.map((profile) => profile.category)).toEqual([
      "development",
      "development",
      "quality",
      "quality",
      "writing",
      "leadership",
      "development",
      "development",
      "quality",
      "development",
      "leadership",
      "development",
      "product",
      "product",
      "product",
      "product",
      "content-creation",
      "content-creation",
      "content-creation",
      "content-creation",
      "content-creation",
      "content-creation",
      "content-creation",
      "content-creation",
    ]);
  });

  it("donne à chaque profil un métier en mots simples, sans jargon", () => {
    expect(byId("frontend-developer").jobTitle).toBe("Développeuse de sites et d'applis");
    expect(byId("backend-developer").jobTitle).toBe("Développeur des coulisses");
    expect(byId("reviewer").jobTitle).toBe("Relectrice de code");
    expect(byId("qa-tester").jobTitle).toBe("Testeur qualité");
    expect(byId("documentation-writer").jobTitle).toBe("Rédactrice technique");
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.jobTitle).not.toMatch(/\b(front|back|QA|reviewer|doc)\b/i);
    }
  });

  it("accorde au féminin ou au masculin selon le profil", () => {
    expect(RECRUITMENT_CATALOGUE.map((profile) => profile.pronoun)).toEqual([
      "elle",
      "il",
      "elle",
      "il",
      "elle",
      "elle",
      "il",
      "elle",
      "elle",
      "il",
      "il",
      "elle",
      "elle",
      "il",
      "elle",
      "il",
      "elle",
      "il",
      "elle",
      "il",
      "elle",
      "il",
      "il",
      "elle",
    ]);
  });

  it("ne change ni le rôle enregistré ni les règles de sécurité des profils", () => {
    expect(byId("frontend-developer").draft.role).toBe("Développeuse front-end");
    for (const profile of RECRUITMENT_CATALOGUE) {
      for (const tool of profile.draft.allowedTools) expect(READ_ONLY_TOOLS).toContain(tool);
    }
  });
});

describe("profileCapabilities : « ce qu'il sait faire » dérivé des outils (#45)", () => {
  const read = { kind: "read", asksFirst: false };
  const edit = { kind: "edit", asksFirst: true };
  const commands = { kind: "commands", asksFirst: true };
  const byId = (id: string) => profileCapabilities(findRecruitmentProfile(id)!);
  const base: RecruitmentProfile = {
    ...findRecruitmentProfile("reviewer")!,
    expectedApprovalTools: [],
  };
  const custom = (
    overrides: Partial<Omit<RecruitmentProfile, "draft">> & {
      draft?: Partial<RecruitmentProfile["draft"]>;
    },
  ): RecruitmentProfile => ({
    ...base,
    ...overrides,
    draft: { ...base.draft, ...overrides.draft },
  });

  it("lecture seule : seulement la lecture, sans demande", () => {
    expect(profileCapabilities(base)).toEqual([read]);
    expect(byId("reviewer")).toEqual([read, commands]);
  });

  it("Edit ou Write prévus : modifier, sur demande", () => {
    expect(byId("documentation-writer")).toEqual([read, edit, commands]);
  });

  it("Bash prévu : commandes, sur demande", () => {
    expect(byId("frontend-developer")).toEqual([read, edit, commands]);
    expect(byId("backend-developer")).toEqual([read, edit, commands]);
    expect(byId("qa-tester")).toEqual([read, edit, commands]);
  });

  it("ne donne le domaine aucun libellé d'interface", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      for (const capability of profileCapabilities(profile))
        expect(capability).not.toHaveProperty("label");
    }
  });

  it("n'inscrit « modifier » que pour Edit ou Write (un seul des deux suffit)", () => {
    const only = (tool: string) => custom({ expectedApprovalTools: [tool] });
    expect(profileCapabilities(only("Write")).map((c) => c.kind)).toEqual(["read", "edit"]);
    expect(profileCapabilities(only("Edit")).map((c) => c.kind)).toEqual(["read", "edit"]);
  });

  it("un outil prévu hors des trois familles ne disparaît pas : « autres actions », sur demande", () => {
    const capabilities = profileCapabilities(custom({ expectedApprovalTools: ["WebFetch"] }));
    expect(capabilities).toEqual([read, { kind: "other", asksFirst: true }]);
  });

  it("un outil d'écriture autorisé sans demande ne « demande » pas avant", () => {
    const profile = custom({
      expectedApprovalTools: ["Write"],
      draft: { allowedTools: [...READ_ONLY_TOOLS, "Edit"], toolApproval: "ask_always" },
    });
    // Edit autorisé mais Write (prévu) demande encore : la famille demande tant qu'un outil demande.
    expect(profileCapabilities(profile)).toContainEqual({ kind: "edit", asksFirst: true });
    const allAllowed = custom({
      expectedApprovalTools: ["Edit"],
      draft: { allowedTools: [...READ_ONLY_TOOLS, "Edit"], toolApproval: "ask_always" },
    });
    expect(profileCapabilities(allAllowed)).toContainEqual({ kind: "edit", asksFirst: false });
  });

  it("une lecture hors allowedTools avec ask_always demande avant", () => {
    const profile = custom({
      expectedApprovalTools: ["Read"],
      draft: { allowedTools: [], toolApproval: "ask_always" },
    });
    expect(profileCapabilities(profile)).toEqual([{ kind: "read", asksFirst: true }]);
  });

  it("auto_read_only : la lecture ne demande pas, même absente de allowedTools", () => {
    const profile = custom({
      expectedApprovalTools: ["Read"],
      draft: { allowedTools: [], toolApproval: "auto_read_only" },
    });
    expect(profileCapabilities(profile)).toEqual([read]);
  });

  it("ask_always sur un profil dont la lecture est dans allowedTools : la lecture ne demande pas (autorisée d'avance)", () => {
    const profile = custom({ draft: { toolApproval: "ask_always" } });
    expect(profileCapabilities(profile)).toEqual([read]);
  });
});

describe("profil Head of Engineering (#90)", () => {
  const profile = findRecruitmentProfile("head-of-engineering");

  it("existe dans la catégorie Direction, avec son identité", () => {
    expect(profile).toBeDefined();
    expect(profile).toMatchObject({
      category: "leadership",
      jobTitle: "Directrice technique",
      pronoun: "elle",
      expectedApprovalTools: ["Write", "Edit", "Bash"],
    });
    expect(profile!.draft).toMatchObject({
      name: "Margaux",
      role: "Head of Engineering",
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#0f172a" },
    });
    expect([...profile!.draft.allowedTools]).toEqual([...READ_ONLY_TOOLS]);
  });

  it("a un prompt de métier complet, sans désigner le prochain agent", () => {
    const prompt = profile!.draft.systemPrompt;
    expect(prompt.startsWith("Tu es Margaux, Head of Engineering")).toBe(true);
    for (const section of [
      "## Ce qu'on peut te demander",
      "## Méthode",
      "## Mode Plan",
      "## Mode Revue",
      "## Formats de réponse",
    ]) {
      expect(prompt).toContain(section);
    }
    expect(prompt).not.toMatch(/profil conseillé/i);
    expect(prompt).not.toMatch(/autres agents/i);
  });
});

describe("profil Lead front-end (#91)", () => {
  const profile = findRecruitmentProfile("frontend-lead");

  it("existe dans la catégorie Développement, avec son identité", () => {
    expect(profile).toBeDefined();
    expect(profile).toMatchObject({
      category: "development",
      jobTitle: "Responsable des interfaces",
      pronoun: "il",
      expectedApprovalTools: ["Edit", "Write", "Bash"],
    });
    expect(profile!.draft).toMatchObject({
      name: "Hugo",
      role: "Lead front-end",
      toolApproval: "ask_always",
      model: "",
      appearance: { color: "#1d4ed8" },
    });
    expect([...profile!.draft.allowedTools]).toEqual([...READ_ONLY_TOOLS]);
  });

  it("a un prompt de métier complet : modes, accessibilité, états, vérifications", () => {
    const prompt = profile!.draft.systemPrompt;
    expect(prompt.startsWith("Tu es Hugo, Lead front-end")).toBe(true);
    for (const part of [
      "## Ce qu'on peut te demander",
      "## Avant d'écrire une ligne",
      "## Principes de construction",
      "## Façon de travailler",
      "## En mode Relire",
      "WCAG 2.2 AA",
      "Core Web Vitals",
    ]) {
      expect(prompt).toContain(part);
    }
    expect(prompt).not.toMatch(/profil conseillé/i);
  });
});

describe("agents tech (#93 à #102)", () => {
  const cases = [
    {
      id: "backend-lead",
      issue: 93,
      category: "development",
      jobTitle: "Responsable des coulisses",
      pronoun: "elle",
      name: "Nadia",
      role: "Lead back-end",
      color: "#7c3aed",
      approval: ["Edit", "Write", "Bash"],
    },
    {
      id: "frontend-developer",
      issue: 94,
      category: "development",
      jobTitle: "Développeuse de sites et d'applis",
      pronoun: "elle",
      name: "Camille",
      role: "Développeuse front-end",
      color: "#3b82f6",
      approval: ["Edit", "Write", "Bash"],
    },
    {
      id: "backend-developer",
      issue: 95,
      category: "development",
      jobTitle: "Développeur des coulisses",
      pronoun: "il",
      name: "Basile",
      role: "Développeur back-end",
      color: "#8b5cf6",
      approval: ["Edit", "Write", "Bash"],
    },
    {
      id: "reviewer",
      issue: 96,
      category: "quality",
      jobTitle: "Relectrice de code",
      pronoun: "elle",
      name: "Rose",
      role: "Code reviewer",
      color: "#f59e0b",
      approval: ["Bash"],
    },
    {
      id: "security-reviewer",
      issue: 97,
      category: "quality",
      jobTitle: "Experte en sécurité du code",
      pronoun: "elle",
      name: "Sofia",
      role: "Security code reviewer",
      color: "#dc2626",
      approval: ["Bash"],
    },
    {
      id: "devops-engineer",
      issue: 98,
      category: "development",
      jobTitle: "Expert mise en ligne et automatisation",
      pronoun: "il",
      name: "Diego",
      role: "Ingénieur DevOps (CI/CD)",
      color: "#ea580c",
      approval: ["Edit", "Write", "Bash"],
    },
    {
      id: "qa-tester",
      issue: 99,
      category: "quality",
      jobTitle: "Testeur qualité",
      pronoun: "il",
      name: "Quentin",
      role: "Testeur QA",
      color: "#ec4899",
      approval: ["Bash", "Write", "Edit"],
    },
    {
      id: "software-architect",
      issue: 100,
      category: "leadership",
      jobTitle: "Architecte de vos logiciels",
      pronoun: "il",
      name: "Arthur",
      role: "Architecte logiciel",
      color: "#0e7490",
      approval: ["Write", "Edit", "Bash"],
    },
    {
      id: "database-expert",
      issue: 101,
      category: "development",
      jobTitle: "Experte de vos données",
      pronoun: "elle",
      name: "Inès",
      role: "Experte bases de données",
      color: "#059669",
      approval: ["Edit", "Write", "Bash"],
    },
    {
      id: "documentation-writer",
      issue: 102,
      category: "writing",
      jobTitle: "Rédactrice technique",
      pronoun: "elle",
      name: "Dorothée",
      role: "Rédactrice technique",
      color: "#84cc16",
      approval: ["Write", "Edit", "Bash"],
    },
  ] as const;

  it.each(cases)("$id (#$issue) a son identité, ses outils et son prompt complet", (expected) => {
    const profile = findRecruitmentProfile(expected.id);
    expect(profile).toBeDefined();
    expect(profile).toMatchObject({
      category: expected.category,
      jobTitle: expected.jobTitle,
      pronoun: expected.pronoun,
    });
    expect([...profile!.expectedApprovalTools]).toEqual([...expected.approval]);
    expect(profile!.draft).toMatchObject({
      name: expected.name,
      role: expected.role,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: expected.color },
    });
    expect([...profile!.draft.allowedTools]).toEqual([...READ_ONLY_TOOLS]);
    expect(profile!.draft.systemPrompt.startsWith(`Tu es ${expected.name},`)).toBe(true);
    expect(profile!.draft.systemPrompt.length).toBeGreaterThan(2500);
  });

  it("les relecteurs ne prévoient aucun outil d'écriture", () => {
    for (const id of ["reviewer", "security-reviewer"]) {
      expect(findRecruitmentProfile(id)!.expectedApprovalTools).not.toContain("Edit");
      expect(findRecruitmentProfile(id)!.expectedApprovalTools).not.toContain("Write");
    }
  });

  it("aucun prompt ne désigne un autre agent", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(profile.draft.systemPrompt).not.toMatch(
        /relectrice sécurité|profil conseillé|confiable à un développeur/i,
      );
    }
  });
});

describe("agents product (#103 à #106)", () => {
  const cases = [
    {
      id: "head-of-product",
      issue: 103,
      jobTitle: "Directrice produit",
      pronoun: "elle",
      name: "Victoire",
      role: "Head of Product",
      color: "#be185d",
    },
    {
      id: "product-manager",
      issue: 104,
      jobTitle: "Chef de produit",
      pronoun: "il",
      name: "Lucas",
      role: "Product Manager",
      color: "#db2777",
    },
    {
      id: "product-owner",
      issue: 105,
      jobTitle: "Responsable du backlog",
      pronoun: "elle",
      name: "Chloé",
      role: "Product Owner",
      color: "#e11d48",
    },
    {
      id: "ux-ui-designer",
      issue: 106,
      jobTitle: "Designer d'expérience et d'interface",
      pronoun: "il",
      name: "Maël",
      role: "Designer UX/UI",
      color: "#ca8a04",
    },
  ] as const;

  it.each(cases)("$id (#$issue) a son identité, ses outils et son prompt complet", (expected) => {
    const profile = findRecruitmentProfile(expected.id);
    expect(profile).toBeDefined();
    expect(profile).toMatchObject({
      category: "product",
      jobTitle: expected.jobTitle,
      pronoun: expected.pronoun,
    });
    // Documents, maquettes et design tokens : écriture sur accord, jamais de commande.
    expect([...profile!.expectedApprovalTools]).toEqual(["Write", "Edit"]);
    expect(profile!.draft).toMatchObject({
      name: expected.name,
      role: expected.role,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: expected.color },
    });
    expect([...profile!.draft.allowedTools]).toEqual([...READ_ONLY_TOOLS]);
    expect(profile!.draft.systemPrompt.startsWith(`Tu es ${expected.name},`)).toBe(true);
    expect(profile!.draft.systemPrompt.length).toBeGreaterThan(2500);
  });

  it("aucun prompt product ne répartit le travail entre rôles", () => {
    for (const { id } of cases) {
      expect(findRecruitmentProfile(id)!.draft.systemPrompt).not.toMatch(
        /## Collaboration|profil conseillé|Les questions qui relèvent|Les choix de stratégie reviennent/,
      );
    }
  });
});

describe("agents création de contenu (#107 à #114)", () => {
  const cases = [
    {
      id: "channel-strategist",
      issue: 107,
      jobTitle: "Stratège de chaîne",
      pronoun: "elle",
      name: "Jade",
      role: "Head of Content",
      color: "#9333ea",
      approval: ["Write", "Edit", "WebSearch", "WebFetch"],
    },
    {
      id: "trend-scout",
      issue: 108,
      jobTitle: "Chasseur de tendances",
      pronoun: "il",
      name: "Malik",
      role: "Veille et idées",
      color: "#14b8a6",
      approval: ["WebSearch", "WebFetch", "Write", "Edit"],
    },
    {
      id: "youtube-scriptwriter",
      issue: 109,
      jobTitle: "Scénariste YouTube",
      pronoun: "elle",
      name: "Clara",
      role: "Scénariste format long",
      color: "#ef4444",
      approval: ["Write", "Edit", "WebSearch", "WebFetch"],
    },
    {
      id: "short-form-scriptwriter",
      issue: 110,
      jobTitle: "Scénariste TikTok, Reels et Shorts",
      pronoun: "il",
      name: "Tom",
      role: "Scénariste formats courts",
      color: "#111827",
      approval: ["Write", "Edit"],
    },
    {
      id: "packaging-expert",
      issue: 111,
      jobTitle: "Experte titres et miniatures",
      pronoun: "elle",
      name: "Lina",
      role: "Packaging et référencement",
      color: "#facc15",
      approval: ["Write", "Edit", "WebSearch", "WebFetch"],
    },
    {
      id: "community-manager",
      issue: 112,
      jobTitle: "Community manager",
      pronoun: "il",
      name: "Sacha",
      role: "Community manager",
      color: "#0ea5e9",
      approval: ["Write", "Edit"],
    },
    {
      id: "editing-assistant",
      issue: 113,
      jobTitle: "Assistant de montage",
      pronoun: "il",
      name: "Noé",
      role: "Assistant de montage",
      color: "#64748b",
      approval: ["Write", "Edit", "Bash"],
    },
    {
      id: "partnerships-manager",
      issue: 114,
      jobTitle: "Chargée de partenariats",
      pronoun: "elle",
      name: "Eva",
      role: "Partenariats et sponsoring",
      color: "#16a34a",
      approval: ["Write", "Edit", "WebSearch", "WebFetch"],
    },
  ] as const;

  it.each(cases)("$id (#$issue) a son identité, ses outils et son prompt complet", (expected) => {
    const profile = findRecruitmentProfile(expected.id);
    expect(profile).toBeDefined();
    expect(profile).toMatchObject({
      category: "content-creation",
      jobTitle: expected.jobTitle,
      pronoun: expected.pronoun,
    });
    expect([...profile!.expectedApprovalTools]).toEqual([...expected.approval]);
    expect(profile!.draft).toMatchObject({
      name: expected.name,
      role: expected.role,
      toolApproval: "ask_always",
      model: "",
      appearance: { color: expected.color },
    });
    expect([...profile!.draft.allowedTools]).toEqual([...READ_ONLY_TOOLS]);
    expect(profile!.draft.systemPrompt.startsWith(`Tu es ${expected.name},`)).toBe(true);
    expect(profile!.draft.systemPrompt.length).toBeGreaterThan(2500);
  });

  it("aucun agent de contenu ne publie : chaque prompt l'interdit", () => {
    for (const { id } of cases) {
      expect(findRecruitmentProfile(id)!.draft.systemPrompt).toMatch(
        /ne publies jamais|n'envoies jamais|ne publies jamais rien/,
      );
    }
  });
});

describe("modèle conseillé (#125)", () => {
  const recommended = (id: string) => findRecruitmentProfile(id)?.recommendedModel;

  it("Opus pour la direction technique, l'architecture et la sécurité", () => {
    expect(recommended("head-of-engineering")).toBe("opus");
    expect(recommended("software-architect")).toBe("opus");
    expect(recommended("security-reviewer")).toBe("opus");
  });

  it("Sonnet pour les développeurs", () => {
    expect(recommended("frontend-developer")).toBe("sonnet");
    expect(recommended("backend-developer")).toBe("sonnet");
  });

  it("Haiku pour le community manager", () => {
    expect(recommended("community-manager")).toBe("haiku");
  });

  it("chaque profil a un choix valide, et le brouillon garde le modèle par défaut", () => {
    for (const profile of RECRUITMENT_CATALOGUE) {
      expect(MODEL_CHOICES).toContain(profile.recommendedModel);
      expect(profile.draft.model).toBe("");
    }
  });
});
