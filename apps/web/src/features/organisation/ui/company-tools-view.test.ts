import { describe, expect, it } from "vitest";
import type { ToolLinkStatus } from "@open-space/shared/domain";
import { toolFixture } from "../../../testing/organisation-fixtures";
import { FEATURED_CONNECTORS } from "../domain/catalogue/featured-connectors";
import {
  accessSaveOutcome,
  toolsUnavailableNote,
  TOOLS_TEXT,
  companyToolsView,
  connectOutcomeMessage,
  describeToolsFailure,
  formErrorsOfFailure,
  removalPrompt,
  toolFailureView,
} from "./company-tools-view";

const github = toolFixture({
  id: "github",
  name: "GitHub",
  url: "https://api.githubcopilot.com/mcp/",
});
const wiki = toolFixture({ id: "wiki", name: "Wiki", url: "https://example.com/mcp" });
const local = toolFixture({
  id: "mon-serveur",
  name: "Mon serveur",
  transport: "stdio",
  url: undefined,
  command: "npx mon-serveur",
});
const plugin = toolFixture({ id: "style", kind: "plugin", name: "Style", path: "plugins/style" });
const browser = { id: "browser", kind: "browser", name: "Navigateur" } as const;

describe("companyToolsView : outils de l'entreprise, par famille", () => {
  it("sans outil : aucun connecteur ajouté, les quatre proposés « Connecter », navigateur éteint", () => {
    const view = companyToolsView({ tools: [] });
    expect(view.connectors).toEqual([]);
    expect(view.plugins).toEqual([]);
    expect(view.browser.on).toBe(false);
    expect(view.featured.map((row) => row.name)).toEqual(["Slack", "Jira", "GitHub", "GitLab"]);
    expect(view.featured.every((row) => row.state === "available")).toBe(true);
    expect(view.featured.map((row) => row.action?.label)).toEqual(Array(4).fill("Connecter"));
  });

  it("un connecteur ajouté : interrupteur allumé, pastille", () => {
    const other = toolFixture({ id: "wiki", name: "Wiki", url: "https://wiki.example.com/mcp" });
    const view = companyToolsView({ tools: [other, local] });
    expect(view.connectors.map((c) => [c.id, c.name, c.initial, c.on])).toEqual([
      ["wiki", "Wiki", "W", true],
      ["mon-serveur", "Mon serveur", "M", true],
    ]);
  });

  it("sans information de liaison (création de l'entreprise) : aucun statut", () => {
    const view = companyToolsView({ tools: [wiki, plugin] });
    expect(view.connectors[0]!.status).toBeNull();
    expect(view.plugins[0]!.status).toBeNull();
  });

  it("décrit la cible : adresse du serveur, ou commande locale", () => {
    const view = companyToolsView({ tools: [wiki, local] });
    expect(view.connectors.map((c) => c.target)).toEqual([
      "https://example.com/mcp",
      "Commande locale : npx mon-serveur",
    ]);
  });

  it("un connecteur proposé déjà ajouté reste dans la liste proposée, pas parmi les autres", () => {
    const view = companyToolsView({ tools: [github] });
    expect(view.featured.map((row) => row.name)).toEqual(["Slack", "Jira", "GitHub", "GitLab"]);
    expect(view.connectors).toEqual([]);
  });

  it("un connecteur ajouté hors liste reste affiché au-dessus", () => {
    const view = companyToolsView({ tools: [github, local] });
    expect(view.connectors.map((c) => c.id)).toEqual(["mon-serveur"]);
  });

  it("chaque ligne proposée porte son initiale, sa description et l'adresse du catalogue", () => {
    const view = companyToolsView({ tools: [] });
    expect(view.featured.map((row) => [row.initial, row.description])).toEqual(
      FEATURED_CONNECTORS.map((c) => [c.name.charAt(0), c.description]),
    );
  });

  it("plugins : nom et chemin local", () => {
    const view = companyToolsView({ tools: [plugin] });
    expect(view.plugins).toEqual([
      { id: "style", name: "Style", initial: "S", on: true, target: "plugins/style", status: null },
    ]);
  });

  it("navigateur : un seul interrupteur, sans statut quand aucune liaison n'est fournie", () => {
    expect(companyToolsView({ tools: [browser] }).browser).toEqual({ on: true, status: null });
    expect(companyToolsView({ tools: [] }).browser).toEqual({ on: false, status: null });
  });

  it("navigateur : l'état fourni par le bridge est repris quand il est activé", () => {
    const links = {
      bridgeLinked: true,
      reports: { [browser.id]: { toolId: browser.id, status: "linked" } },
    } as const;
    expect(companyToolsView({ tools: [browser], links }).browser.status?.label).toBe("Relié");
    expect(companyToolsView({ tools: [], links }).browser.status).toBeNull();
  });

  it("l'état fourni par le bridge est repris par chaque connecteur et chaque plugin", () => {
    const view = companyToolsView({
      tools: [wiki, local, plugin],
      links: {
        bridgeLinked: true,
        reports: {
          wiki: { toolId: "wiki", status: "linked" },
          style: { toolId: "style", status: "changed" },
        },
      },
    });
    expect(view.connectors.map((c) => c.status?.label)).toEqual(["Relié", "Vérification…"]);
    expect(view.plugins[0]!.status?.label).toBe("Modifié : à relier de nouveau");
    expect(view.plugins[0]!.status?.action?.label).toBe("Relier");
  });

  it("bridge non relié : chaque outil le dit, sans bouton", () => {
    const view = companyToolsView({ tools: [wiki], links: { bridgeLinked: false, reports: {} } });
    expect(view.connectors[0]!.status).toMatchObject({ label: "Bridge non relié", action: null });
  });

  it("le rappel des identifiants et l'avertissement de confiance sont fournis", () => {
    expect(TOOLS_TEXT.credentials).toBe("Vos identifiants restent sur votre ordinateur.");
    expect(TOOLS_TEXT.trust).toBe("N'ajoutez que des connecteurs de confiance.");
  });
});

const slackTool = toolFixture({ id: "slack", name: "Slack", url: "https://mcp.slack.com/mcp" });
const linked = (status: ToolLinkStatus, message?: string) => ({
  bridgeLinked: true,
  reports: { slack: { toolId: "slack", status, ...(message ? { message } : {}) } },
});
const slackRow = (input: Parameters<typeof companyToolsView>[0]) =>
  companyToolsView(input).featured.find((row) => row.id === "slack")!;

describe("companyToolsView : état d'une ligne proposée", () => {
  it("disponible : « Connecter », sans message", () => {
    const row = slackRow({ tools: [], links: { bridgeLinked: true, reports: {} } });
    expect(row).toMatchObject({ state: "available", statusText: null, canRemove: false });
    expect(row.action).toEqual({
      kind: "connect",
      label: "Connecter",
      accessibleLabel: "Connecter Slack",
      disabled: false,
    });
  });

  it("bridge non relié : « Reliez d'abord votre ordinateur », sans bouton", () => {
    const row = slackRow({ tools: [], links: { bridgeLinked: false, reports: {} } });
    expect(row).toMatchObject({
      state: "offline",
      statusText: "Reliez d'abord votre ordinateur",
      action: null,
    });
  });

  it("en attente de la confirmation locale ou du navigateur : « Connexion en cours… » inactif", () => {
    for (const status of ["awaiting_local_approval", "connecting"] as const) {
      const row = slackRow({ tools: [slackTool], links: linked(status) });
      expect(row.state, status).toBe("connecting");
      expect(row.action).toMatchObject({ label: "Connexion en cours…", disabled: true });
      expect(row.statusText).toContain("Connexion en cours");
    }
    expect(slackRow({ tools: [slackTool], links: linked("connecting") }).statusText).toContain(
      "Terminez la connexion dans votre navigateur",
    );
  });

  it("connecté : « Connecté » et retrait possible, sans bouton de connexion", () => {
    const row = slackRow({ tools: [slackTool], links: linked("linked") });
    expect(row).toMatchObject({ state: "connected", statusText: "Connecté", canRemove: true });
    expect(row.action).toBeNull();
  });

  it("échec : la phrase du bridge et « Réessayer »", () => {
    for (const status of ["expired", "invalid", "unreachable", "changed", "unsupported"] as const) {
      const row = slackRow({ tools: [slackTool], links: linked(status, "Connexion refusée.") });
      expect(row.state, status).toBe("failed");
      expect(row.statusText).toBe("Échec : Connexion refusée.");
      expect(row.action).toMatchObject({ kind: "retry", label: "Réessayer", disabled: false });
      expect(row.canRemove).toBe(true);
    }
  });

  it("échec sans phrase du bridge : « Échec » seul", () => {
    expect(slackRow({ tools: [slackTool], links: linked("invalid") }).statusText).toBe("Échec");
  });

  it("non relié sans phrase (réponse à une vérification) : « Connecter » de nouveau", () => {
    const row = slackRow({ tools: [slackTool], links: linked("unlinked") });
    expect(row).toMatchObject({ state: "available", canRemove: true });
    expect(row.action?.label).toBe("Connecter");
  });

  it("non relié AVEC une phrase du bridge (refus, délai, échec) : « Échec » et « Réessayer »", () => {
    const row = slackRow({
      tools: [slackTool],
      links: linked("unlinked", "Connexion refusée sur l'ordinateur."),
    });
    expect(row).toMatchObject({
      state: "failed",
      statusText: "Échec : Connexion refusée sur l'ordinateur.",
    });
    expect(row.action).toMatchObject({ kind: "retry", label: "Réessayer", disabled: false });
  });

  it("« lancez le bridge dans un terminal » : « À faire », pas « Échec »", () => {
    const row = slackRow({
      tools: [slackTool],
      links: linked(
        "awaiting_local_approval",
        "Confirmation impossible : lancez le bridge dans un terminal.",
      ),
    });
    expect(row.statusText).toBe(
      "À faire : Confirmation impossible : lancez le bridge dans un terminal.",
    );
    expect(row.action).toMatchObject({ kind: "retry", label: "Réessayer" });
  });

  it("un bouton inactif garde le nom du connecteur", () => {
    expect(slackRow({ tools: [slackTool], links: linked("connecting") }).action).toMatchObject({
      accessibleLabel: "Connexion en cours pour Slack",
    });
    expect(
      slackRow({ tools: [slackTool], links: { bridgeLinked: true, reports: {} } }).action,
    ).toMatchObject({ accessibleLabel: "Vérification de Slack" });
  });

  it("ajouté, état pas encore connu : « Vérification… », bouton inactif (le focus ne se perd pas)", () => {
    const row = slackRow({
      tools: [slackTool],
      links: { bridgeLinked: true, reports: {} },
    });
    expect(row).toMatchObject({ state: "checking", statusText: "Vérification…" });
    expect(row.action).toMatchObject({ label: "Vérification…", disabled: true });
  });

  it("création (aucune liaison fournie) : disponible, puis « à connecter après la création »", () => {
    expect(slackRow({ tools: [] })).toMatchObject({ state: "available" });
    const added = slackRow({ tools: [slackTool] });
    expect(added).toMatchObject({
      state: "pending-creation",
      statusText: "À connecter après la création",
      canRemove: true,
      action: null,
    });
  });

  it("création, ordinateur relié : « Se connectera après la création »", () => {
    expect(slackRow({ tools: [slackTool], linkAfterCreation: true }).statusText).toBe(
      "Se connectera après la création",
    );
  });

  it("refus d'ajout par l'API : « Échec », la phrase et « Réessayer » (même sans outil ajouté)", () => {
    const row = slackRow({
      tools: [],
      links: { bridgeLinked: true, reports: {} },
      rowErrors: { slack: "Les outils ne sont pas disponibles pour le moment. Réessayez." },
    });
    expect(row).toMatchObject({
      state: "failed",
      statusText: "Les outils ne sont pas disponibles pour le moment. Réessayez.",
      tone: "error",
    });
    expect(row.action).toMatchObject({
      kind: "retry",
      accessibleLabel: "Réessayer Slack",
      disabled: false,
    });
  });

  it("l'erreur locale ne survit pas à un changement d'état (en cours, connecté)", () => {
    for (const status of ["connecting", "awaiting_local_approval", "linked"] as const) {
      const row = slackRow({
        tools: [slackTool],
        links: linked(status),
        rowErrors: { slack: "Ancienne erreur." },
      });
      expect(row.statusText, status).not.toContain("Ancienne erreur.");
    }
  });

  it("une erreur locale ne remplace pas « Reliez d'abord votre ordinateur »", () => {
    const row = slackRow({
      tools: [],
      links: { bridgeLinked: false, reports: {} },
      rowErrors: { slack: "Ancienne erreur." },
    });
    expect(row.statusText).toBe("Reliez d'abord votre ordinateur");
  });

  it("un autre outil au même identifiant n'est pas absorbé par la ligne proposée", () => {
    const impostor = toolFixture({
      id: "slack",
      name: "Slack",
      url: "https://autre.example.com/mcp",
    });
    const view = companyToolsView({ tools: [impostor] });
    expect(view.connectors.map((c) => c.id)).toEqual(["slack"]);
    expect(view.featured[0]).toMatchObject({ state: "available", canRemove: false });
    const plugin = toolFixture({ id: "github", kind: "plugin", name: "GitHub", path: "p/gh" });
    expect(companyToolsView({ tools: [plugin] }).plugins.map((p) => p.id)).toEqual(["github"]);
  });

  it("bridge trop ancien (< v19) : invite à le mettre à jour, sans bouton (le flux de mise à jour a son écran)", () => {
    const links = { bridgeLinked: true, reports: {} };
    const recent = slackRow({ tools: [], links, bridgeVersion: 18 });
    expect(recent.state).toBe("update-bridge");
    expect(recent.statusText).toBe("Mettez à jour l'assistant pour vous connecter");
    expect(recent.action).toBeNull();
    const old = slackRow({ tools: [], links, bridgeVersion: 12 });
    expect(old.state).toBe("update-bridge");
    expect(old.action).toBeNull();
  });

  it("bridge à jour ou version inconnue : « Connecter »", () => {
    const links = { bridgeLinked: true, reports: {} };
    expect(slackRow({ tools: [], links, bridgeVersion: 19 }).state).toBe("available");
    expect(slackRow({ tools: [], links, bridgeVersion: null }).state).toBe("available");
  });

  it("une ligne déjà connectée n'est pas touchée par la version", () => {
    expect(slackRow({ tools: [slackTool], links: linked("linked"), bridgeVersion: 12 }).state).toBe(
      "connected",
    );
  });
});

describe("connectOutcomeMessage : message affiché sur la ligne après « Connecter »", () => {
  const added = toolFixture({ id: "slack", name: "Slack" });

  it("tout est parti : aucun message", () => {
    expect(connectOutcomeMessage({ ok: true, tool: added, linkRequested: true })).toBeNull();
  });

  it("refus de l'ajout : la phrase du serveur", () => {
    expect(
      connectOutcomeMessage({
        ok: false,
        error: { kind: "rejected", code: "tool_exists", message: "Déjà là." },
      }),
    ).toBe("Déjà là.");
    expect(connectOutcomeMessage({ ok: false, error: { kind: "unavailable" } })).toBe(
      "Les outils ne sont pas disponibles pour le moment. Réessayez.",
    );
  });

  it("liaison non partie : on dit de vérifier le bridge", () => {
    expect(connectOutcomeMessage({ ok: true, tool: added, linkRequested: false })).toBe(
      "Impossible de joindre le bridge : vérifiez qu'il est lancé et relié.",
    );
  });

  it("création de l'entreprise : une liaison non partie n'est pas une erreur", () => {
    expect(
      connectOutcomeMessage({ ok: true, tool: added, linkRequested: false }, false),
    ).toBeNull();
  });
});

describe("describeToolsFailure : refus de l'API en français", () => {
  it("un refus affichable garde le message du serveur", () => {
    expect(
      describeToolsFailure({ kind: "rejected", code: "invalid", message: "URL invalide." }),
    ).toBe("URL invalide.");
  });

  it("indisponible : message neutre qui invite à réessayer", () => {
    expect(describeToolsFailure({ kind: "unavailable" })).toBe(
      "Les outils ne sont pas disponibles pour le moment. Réessayez.",
    );
  });

  it("session perdue : on le dit", () => {
    expect(describeToolsFailure({ kind: "unauthenticated" })).toBe(
      "Votre session a expiré : reconnectez-vous.",
    );
  });
});

describe("removalPrompt : confirmation avant de retirer un outil", () => {
  it("nomme l'outil et prévient de la perte pour les bureaux et agents", () => {
    expect(removalPrompt("GitHub")).toBe(
      "Retirer GitHub ? Les bureaux et agents qui le choisissaient le perdront.",
    );
  });
});

describe("toolFailureView : message et champ d'un refus serveur", () => {
  it("un refus garde son champ", () => {
    expect(
      toolFailureView({
        kind: "rejected",
        code: "invalid",
        message: "URL invalide.",
        field: "url",
      }),
    ).toEqual({ message: "URL invalide.", field: "url" });
  });

  it("indisponible : pas de champ", () => {
    expect(toolFailureView({ kind: "unavailable" }).field).toBeUndefined();
  });
});

describe("formErrorsOfFailure : champ concerné du formulaire", () => {
  const known = ["name", "url"];

  it("un champ connu reçoit le message", () => {
    expect(formErrorsOfFailure({ message: "URL invalide.", field: "url" }, known)).toEqual({
      url: "URL invalide.",
    });
  });

  it("un champ inconnu ou absent : message du formulaire", () => {
    expect(formErrorsOfFailure({ message: "Non.", field: "x" }, known)).toEqual({ form: "Non." });
    expect(formErrorsOfFailure({ message: "Non." }, known)).toEqual({ form: "Non." });
  });
});

describe("accessSaveOutcome : enregistrement des outils après construction ou embauche", () => {
  it("succès : enregistré", () => {
    expect(accessSaveOutcome("office", "Salle", { ok: true })).toEqual({ status: "saved" });
    expect(accessSaveOutcome("agent", "Léa", { ok: true })).toEqual({ status: "saved" });
  });

  it("échec d'un bureau : le message dit qu'il est construit et où régler les outils", () => {
    expect(
      accessSaveOutcome("office", "Salle", { ok: false, error: { kind: "unavailable" } }),
    ).toEqual({
      status: "failed",
      message:
        "Le bureau est construit, mais ses outils n'ont pas été enregistrés : Les outils ne sont pas disponibles pour le moment. Réessayez. Réglez-les dans « Mes bureaux ».",
    });
  });

  it("échec d'un agent : le message nomme l'agent et renvoie à sa fiche", () => {
    const outcome = accessSaveOutcome("agent", "Léa", {
      ok: false,
      error: { kind: "unauthenticated" },
    });
    expect(outcome).toEqual({
      status: "failed",
      message:
        "Léa est embauché(e), mais ses outils n'ont pas été enregistrés : Votre session a expiré : reconnectez-vous. Réglez-les dans sa fiche.",
    });
  });
});

describe("toolsUnavailableNote : outils de l'entreprise indisponibles", () => {
  it("bureau : il aura tous les outils de l'entreprise", () => {
    expect(toolsUnavailableNote("office")).toBe(
      "Outils indisponibles : le bureau aura tous ceux de l'entreprise.",
    );
  });

  it("agent : il aura tous ceux de l'entreprise (ou du bureau)", () => {
    expect(toolsUnavailableNote("agent")).toBe(
      "Outils indisponibles : l'agent aura tous ceux de son bureau.",
    );
  });
});
