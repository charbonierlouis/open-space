import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture, toolFixture } from "../../../testing/organisation-fixtures";
import type { ToolAccess } from "../domain/tool-access";
import {
  effectiveToolsView,
  sameToolAccess,
  switchAllMode,
  submittableAccess,
  toggleTool,
  toolAccessView,
  toolInitial,
} from "./tool-access-view";

const github = toolFixture({ id: "github", name: "GitHub" });
const notion = toolFixture({ id: "notion", name: "Notion" });
const plugin = toolFixture({ id: "style", kind: "plugin", name: "Style", path: "style" });
const browser = { id: "browser", kind: "browser", name: "Navigateur" } as const;
const company = [github, notion, plugin, browser];
const explicit = (...toolIds: string[]): ToolAccess => ({ mode: "explicit", toolIds });
const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);

describe("toolInitial : la pastille à initiale (pas de logo)", () => {
  it("première lettre du nom, en majuscule, accents conservés", () => {
    expect(toolInitial("GitHub")).toBe("G");
    expect(toolInitial("  élan")).toBe("É");
  });
  it("nom vide : « ? »", () => expect(toolInitial("  ")).toBe("?"));
});

describe("toolAccessView : outils proposés au niveau bureau", () => {
  const offered = company.map((tool) => tool.id);

  it("mode « tous » (hérité) : tout est coché, en lecture seule, et dit « Tous les outils de l'entreprise »", () => {
    const view = toolAccessView({
      level: "office",
      subjectName: "Alpha",
      companyTools: company,
      offeredIds: offered,
      access: { mode: "inherit" },
    });
    expect(view.title).toBe("Outils du bureau");
    expect(view.inherited).toBe(true);
    expect(view.allLabel).toBe("Tous les outils de l'entreprise");
    expect(view.summary).toBe("Tous les outils de l'entreprise (4)");
    expect(view.rows.every((row) => row.checked && row.disabled)).toBe(true);
    expect(ids(view.rows)).toEqual(["github", "notion", "style", "browser"]);
  });

  it("sélection explicite : seules les cases choisies sont cochées, toutes modifiables", () => {
    const view = toolAccessView({
      level: "office",
      subjectName: "Alpha",
      companyTools: company,
      offeredIds: offered,
      access: explicit("github", "browser"),
    });
    expect(view.inherited).toBe(false);
    expect(view.rows.map((row) => [row.id, row.checked, row.disabled])).toEqual([
      ["github", true, false],
      ["notion", false, false],
      ["style", false, false],
      ["browser", true, false],
    ]);
    expect(view.summary).toBe("2 outils sur 4");
  });

  it("une sélection explicite à un seul outil : singulier", () => {
    const view = toolAccessView({
      level: "office",
      subjectName: "Alpha",
      companyTools: company,
      offeredIds: offered,
      access: explicit("github"),
    });
    expect(view.summary).toBe("1 outil sur 4");
  });

  it("une entreprise sans outil : rien à choisir, et on le dit", () => {
    const view = toolAccessView({
      level: "office",
      subjectName: "Alpha",
      companyTools: [],
      offeredIds: [],
      access: { mode: "inherit" },
    });
    expect(view.rows).toEqual([]);
    expect(view.empty).toBe("Aucun outil dans l'entreprise : ajoutez-en d'abord.");
  });

  it("le mode « tous » se distingue de la sélection explicite par son libellé de mode", () => {
    const base = {
      level: "office" as const,
      subjectName: "Alpha",
      companyTools: company,
      offeredIds: offered,
    };
    const all = toolAccessView({ ...base, access: { mode: "inherit" } });
    const some = toolAccessView({ ...base, access: explicit("github") });
    expect(all.modeLabel).not.toBe(some.modeLabel);
    expect(all.modeLabel).toBe("Tous");
    expect(some.modeLabel).toBe("Sélection");
  });

  it("un outil ajouté à l'entreprise apparaît, coché, en mode « tous » ; pas en sélection explicite", () => {
    const added = toolFixture({ id: "linear", name: "Linear" });
    const grown = [...company, added];
    const grownIds = grown.map((tool) => tool.id);
    const inherited = toolAccessView({
      level: "office",
      subjectName: "Alpha",
      companyTools: grown,
      offeredIds: grownIds,
      access: { mode: "inherit" },
    });
    expect(inherited.rows.find((row) => row.id === "linear")).toMatchObject({ checked: true });
    expect(inherited.summary).toBe("Tous les outils de l'entreprise (5)");
    const chosen = toolAccessView({
      level: "office",
      subjectName: "Alpha",
      companyTools: grown,
      offeredIds: grownIds,
      access: explicit("github"),
    });
    expect(chosen.rows.find((row) => row.id === "linear")).toMatchObject({
      checked: false,
      disabled: false,
    });
  });
});

describe("toolAccessView : outils proposés au niveau agent (parmi ceux du bureau)", () => {
  const officeOffered = ["github", "browser"];

  it("un outil absent du bureau s'affiche désactivé, décoché, avec « pas dans ce bureau »", () => {
    const view = toolAccessView({
      level: "agent",
      subjectName: "Léa",
      parent: "office",
      companyTools: company,
      offeredIds: officeOffered,
      access: explicit("github"),
    });
    expect(view.title).toBe("Outils de Léa");
    expect(view.allLabel).toBe("Tous les outils du bureau");
    expect(view.rows.map((row) => [row.id, row.checked, row.disabled, row.note])).toEqual([
      ["github", true, false, null],
      ["notion", false, true, "pas dans ce bureau"],
      ["style", false, true, "pas dans ce bureau"],
      ["browser", false, false, null],
    ]);
    expect(view.summary).toBe("1 outil sur 2");
  });

  it("mode « tous » : seuls les outils du bureau sont cochés ; les autres restent désactivés", () => {
    const view = toolAccessView({
      level: "agent",
      subjectName: "Léa",
      parent: "office",
      companyTools: company,
      offeredIds: officeOffered,
      access: { mode: "inherit" },
    });
    expect(view.rows.map((row) => [row.id, row.checked])).toEqual([
      ["github", true],
      ["notion", false],
      ["style", false],
      ["browser", true],
    ]);
    expect(view.summary).toBe("Tous les outils du bureau (2)");
  });

  it("agent sans bureau : limité par l'entreprise seulement, libellé en conséquence", () => {
    const view = toolAccessView({
      level: "agent",
      subjectName: "Léa",
      parent: "company",
      companyTools: company,
      offeredIds: company.map((tool) => tool.id),
      access: { mode: "inherit" },
    });
    expect(view.allLabel).toBe("Tous les outils de l'entreprise");
    expect(view.rows.every((row) => row.note === null)).toBe(true);
  });

  it("une sélection explicite qui cite un outil que le bureau a perdu ne le coche pas", () => {
    const view = toolAccessView({
      level: "agent",
      subjectName: "Léa",
      parent: "office",
      companyTools: company,
      offeredIds: ["github"],
      access: explicit("github", "notion"),
    });
    expect(view.rows.find((row) => row.id === "notion")).toMatchObject({ checked: false });
  });
});

describe("bascule hérité / explicite et cases", () => {
  const offered = ["github", "notion", "browser"];

  it("passer de « tous » à explicite pré-coche tout ce qui est proposé", () => {
    expect(switchAllMode({ mode: "inherit" }, false, offered)).toEqual(
      explicit("github", "notion", "browser"),
    );
  });

  it("repasser à « tous » revient à hérité, quelle que soit la sélection", () => {
    expect(switchAllMode(explicit("github"), true, offered)).toEqual({ mode: "inherit" });
  });

  it("garder le mode demandé ne change rien (explicite → explicite garde la sélection)", () => {
    const current = explicit("github");
    expect(switchAllMode(current, false, offered)).toBe(current);
    const inherit: ToolAccess = { mode: "inherit" };
    expect(switchAllMode(inherit, true, offered)).toBe(inherit);
  });

  it("décocher puis recocher une case, dans l'ordre du niveau supérieur", () => {
    const start = explicit("github", "notion", "browser");
    const without = toggleTool(start, "notion", offered);
    expect(without).toEqual(explicit("github", "browser"));
    expect(toggleTool(without, "notion", offered)).toEqual(explicit("github", "notion", "browser"));
  });

  it("une case hors de ce que le niveau supérieur propose ne se coche pas", () => {
    const start = explicit("github");
    expect(toggleTool(start, "style", offered)).toBe(start);
  });

  it("cocher en mode hérité : devient explicite avec tout, moins la case décochée", () => {
    expect(toggleTool({ mode: "inherit" }, "notion", offered)).toEqual(
      explicit("github", "browser"),
    );
  });

  it("sameToolAccess : même mode et même sélection, sans tenir compte de l'ordre", () => {
    expect(sameToolAccess({ mode: "inherit" }, { mode: "inherit" })).toBe(true);
    expect(sameToolAccess(explicit("a", "b"), explicit("b", "a"))).toBe(true);
    expect(sameToolAccess(explicit("a"), explicit("a", "b"))).toBe(false);
    expect(sameToolAccess({ mode: "inherit" }, explicit("a"))).toBe(false);
  });
});

describe("effectiveToolsView : outils effectifs de l'agent et niveau qui les limite", () => {
  const office = (access: ToolAccess) =>
    officeFixture({ id: "o", name: "Alpha", toolAccess: access });
  const agent = (access: ToolAccess) =>
    agentFixture({ id: "a", name: "Léa", officeId: "o", toolAccess: access });

  it("tout en hérité : tous les outils de l'entreprise, aucune limite", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: office({ mode: "inherit" }),
      agent: agent({ mode: "inherit" }),
    });
    expect(ids(view.rows)).toEqual(["github", "notion", "style", "browser"]);
    expect(view.limits).toEqual([]);
    expect(view.summary).toBe("4 outils");
  });

  it("le bureau limite : le lien désigne le réglage du bureau", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: office(explicit("github", "notion")),
      agent: agent({ mode: "inherit" }),
    });
    expect(ids(view.rows)).toEqual(["github", "notion"]);
    expect(view.limits).toEqual([
      {
        level: "office",
        text: "Le bureau « Alpha » limite ses outils : 2 sur 4.",
        linkLabel: "Régler les outils du bureau",
      },
    ]);
  });

  it("l'agent limite : le lien désigne le réglage de l'agent", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: office({ mode: "inherit" }),
      agent: agent(explicit("browser")),
    });
    expect(ids(view.rows)).toEqual(["browser"]);
    expect(view.summary).toBe("1 outil");
    expect(view.limits).toEqual([
      {
        level: "agent",
        text: "Léa limite ses outils : 1 sur 4.",
        linkLabel: "Régler les outils de Léa",
      },
    ]);
  });

  it("le bureau et l'agent limitent : deux liens, le bureau d'abord", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: office(explicit("github", "notion", "browser")),
      agent: agent(explicit("github")),
    });
    expect(view.limits.map((limit) => limit.level)).toEqual(["office", "agent"]);
    expect(view.limits[1]!.text).toBe("Léa limite ses outils : 1 sur 3.");
  });

  it("agent sans bureau : seul l'agent peut limiter", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: null,
      agent: agentFixture({ id: "a", name: "Léa", officeId: null, toolAccess: explicit("github") }),
    });
    expect(ids(view.rows)).toEqual(["github"]);
    expect(view.limits.map((limit) => limit.level)).toEqual(["agent"]);
  });

  it("une entreprise sans outil : aucun outil, aucune limite", () => {
    const view = effectiveToolsView({
      companyTools: [],
      office: office({ mode: "inherit" }),
      agent: agent({ mode: "inherit" }),
    });
    expect(view.rows).toEqual([]);
    expect(view.summary).toBe("Aucun outil");
    expect(view.limits).toEqual([]);
  });

  it("le CEO n'utilise aucun outil", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: office({ mode: "inherit" }),
      agent: { ...agent({ mode: "inherit" }), kind: "ceo" },
    });
    expect(view.rows).toEqual([]);
    expect(view.summary).toBe("Le CEO n'utilise aucun outil.");
    expect(view.limits).toEqual([]);
  });

  it("chaque ligne porte une pastille à initiale et le type en toutes lettres", () => {
    const view = effectiveToolsView({
      companyTools: company,
      office: null,
      agent: agentFixture({ id: "a", name: "Léa", officeId: null }),
    });
    expect(view.rows.map((row) => [row.initial, row.kindLabel])).toEqual([
      ["G", "Connecteur"],
      ["N", "Connecteur"],
      ["S", "Plugin"],
      ["N", "Navigateur"],
    ]);
  });
});

describe("submittableAccess : ce qu'on envoie au serveur", () => {
  it("hérité : tel quel", () => {
    expect(submittableAccess({ mode: "inherit" }, ["a"])).toEqual({ mode: "inherit" });
  });

  it("explicite : seulement ce que le niveau supérieur propose encore (jamais un refus 422 évitable)", () => {
    expect(submittableAccess(explicit("a", "gone", "b"), ["a", "b", "c"])).toEqual(
      explicit("a", "b"),
    );
  });

  it("une sélection vide reste une sélection explicite vide (aucun outil)", () => {
    expect(submittableAccess(explicit("gone"), ["a"])).toEqual(explicit());
  });
});
