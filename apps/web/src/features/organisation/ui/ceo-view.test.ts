import { describe, expect, it } from "vitest";
import { agentFixture, officeFixture } from "../../../testing/organisation-fixtures";
import type { CeoRequestEntry } from "../application/ceo-delegation";
import { USER_CHOICE_REASON } from "../domain/ceo-decision";
import type { CeoTeamMember } from "../domain/ceo-team";
import {
  CEO_OPTION,
  ceoAnnouncement,
  ceoDialogView,
  ceoEntryLine,
  ceoFailureMessage,
  decisionTrace,
  editedPrompt,
  findCeo,
  teamChoices,
} from "./ceo-view";

const brief = { id: "t1", title: "Corriger le bouton de paiement", description: "Sur mobile" };
const camille: CeoTeamMember = {
  agentId: "camille",
  name: "Camille",
  role: "Développeuse front",
  officeId: "studio",
  officeName: "Studio Web",
  project: "site",
  busy: false,
};
const boris: CeoTeamMember = {
  ...camille,
  agentId: "boris",
  name: "Boris",
  role: "Dév back",
  officeName: "API",
  project: "",
  busy: true,
};

const thinking: CeoRequestEntry = { phase: "thinking", taskId: "t1", brief };
const proposal = (
  override: Partial<Extract<CeoRequestEntry, { phase: "proposal" }>> = {},
): CeoRequestEntry => ({
  phase: "proposal",
  taskId: "t1",
  brief,
  decision: { kind: "assign", agentId: "camille", reason: "Elle fait du front." },
  team: [camille, boris],
  error: null,
  ...override,
});

describe("l'option « Laisser le CEO décider »", () => {
  it("a le libellé et la phrase de la maquette", () => {
    expect(CEO_OPTION.label).toBe("Laisser le CEO décider");
    expect(CEO_OPTION.detail).toBe("Il choisit la bonne personne et vous dit pourquoi");
  });

  it("findCeo trouve l'agent et le bureau du CEO, ou rien", () => {
    const office = officeFixture({ id: "co", kind: "ceo" });
    const ceo = agentFixture({ id: "ceo", kind: "ceo", officeId: "co" });
    expect(findCeo([agentFixture(), ceo], [officeFixture(), office])).toEqual({
      officeId: "co",
      agentId: "ceo",
    });
    expect(findCeo([agentFixture()], [officeFixture()])).toBeNull();
    expect(findCeo([ceo], [officeFixture()])).toBeNull();
  });
});

describe("messages d'échec", () => {
  it.each([
    ["not_linked", "relié"],
    ["team_unavailable", "équipe"],
    ["ceo_busy", "autre"],
    ["invalid_decision", "exploitable"],
    ["timeout", "trop de temps"],
    ["execution_error", "Claude"],
    ["invalid_request", "refusé"],
    ["not_signed_in", "Claude n'est pas connecté"],
  ] as const)("%s : message clair, en français", (kind, fragment) => {
    expect(ceoFailureMessage(kind)).toContain(fragment);
  });
});

describe("ligne d'état de la carte", () => {
  it("le CEO réfléchit", () => {
    expect(ceoEntryLine(thinking)).toEqual({ tone: "live", text: "Le CEO réfléchit…" });
  });
  it("en file : il traite d'abord une autre tâche", () => {
    expect(ceoEntryLine({ phase: "queued", taskId: "t1", brief })).toMatchObject({ tone: "live" });
    expect(ceoEntryLine({ phase: "queued", taskId: "t1", brief, paused: true })).toEqual({
      tone: "waiting",
      text: "En pause : limite d'utilisation",
    });
  });
  it("proposition à valider", () => {
    expect(ceoEntryLine(proposal())).toEqual({
      tone: "waiting",
      text: "Le CEO a une proposition à valider",
    });
  });
  it("échec : le message", () => {
    expect(ceoEntryLine({ phase: "failed", taskId: "t1", brief, failure: "timeout" })).toEqual({
      tone: "alert",
      text: ceoFailureMessage("timeout"),
    });
  });
  it("embauche suggérée", () => {
    expect(
      ceoEntryLine({
        phase: "hire",
        taskId: "t1",
        brief,
        suggestedRole: "Designer UI",
        reason: "x",
      }),
    ).toMatchObject({ tone: "warning", text: expect.stringContaining("Designer UI") });
  });
  it("sans demande : en attente de la décision du CEO", () => {
    expect(ceoEntryLine(undefined)).toEqual({
      tone: "info",
      text: "En attente de la décision du CEO",
    });
  });
});

describe("fenêtre « Le CEO propose »", () => {
  it("sans demande : propose de confier la tâche au CEO", () => {
    expect(ceoDialogView(undefined, brief.title)).toMatchObject({ kind: "idle" });
  });

  it("réfléchit : annonce « Le CEO réfléchit… »", () => {
    expect(ceoDialogView(thinking, brief.title)).toMatchObject({
      kind: "thinking",
      heading: "Le CEO réfléchit…",
      queued: false,
    });
    expect(ceoDialogView({ phase: "queued", taskId: "t1", brief }, brief.title)).toMatchObject({
      kind: "thinking",
      queued: true,
    });
  });

  it("proposition : rappel de la tâche, agent (nom · rôle, bureau · projet · libre), pourquoi, bouton", () => {
    expect(ceoDialogView(proposal(), brief.title)).toMatchObject({
      kind: "proposal",
      heading: "Le CEO propose",
      taskTitle: brief.title,
      agent: {
        name: "Camille",
        role: "Développeuse front",
        where: "Studio Web · site · libre",
      },
      reason: "Pourquoi : Elle fait du front.",
      confirmLabel: "Confier à Camille",
      reformulatedPrompt: null,
      error: null,
      assigning: false,
    });
  });

  it("l'agent occupé et sans projet est décrit sans trou", () => {
    const view = ceoDialogView(
      proposal({ decision: { kind: "assign", agentId: "boris", reason: "Back." } }),
      brief.title,
    );
    expect(view).toMatchObject({
      agent: { where: "API · occupé(e)" },
      confirmLabel: "Confier à Boris",
    });
  });

  it("agent hors de l'équipe lue : proposition sans fiche, bouton neutre", () => {
    const view = ceoDialogView(
      proposal({ decision: { kind: "assign", agentId: "zoe", reason: "Elle." } }),
      brief.title,
    );
    expect(view).toMatchObject({ agent: null, confirmLabel: "Confier à cet agent" });
  });

  it("garde la consigne reformulée, le refus du serveur et l'affectation en cours", () => {
    const view = ceoDialogView(
      proposal({
        decision: {
          kind: "assign",
          agentId: "camille",
          reason: "ok",
          reformulatedPrompt: "Corrige.",
        },
        error: "Plus en attente.",
      }),
      brief.title,
    );
    expect(view).toMatchObject({ reformulatedPrompt: "Corrige.", error: "Plus en attente." });
    expect(
      ceoDialogView(
        {
          phase: "assigning",
          taskId: "t1",
          brief,
          decision: { kind: "assign", agentId: "camille", reason: "ok" },
          team: [camille],
        },
        brief.title,
      ),
    ).toMatchObject({ kind: "proposal", assigning: true });
  });

  it("embauche : « Personne n'a ce profil : embaucher un(e) … ? »", () => {
    expect(
      ceoDialogView(
        {
          phase: "hire",
          taskId: "t1",
          brief,
          suggestedRole: "Designer UI",
          reason: "Aucun design.",
        },
        brief.title,
      ),
    ).toMatchObject({
      kind: "hire",
      message: "Personne n'a ce profil : embaucher un(e) Designer UI ?",
      reason: "Pourquoi : Aucun design.",
      role: "Designer UI",
    });
  });

  it("échec : message clair", () => {
    expect(
      ceoDialogView({ phase: "failed", taskId: "t1", brief, failure: "not_linked" }, brief.title),
    ).toMatchObject({ kind: "failed", message: ceoFailureMessage("not_linked") });
  });

  it("échec faute de connexion à Claude (#216) : propose de se connecter", () => {
    expect(
      ceoDialogView(
        { phase: "failed", taskId: "t1", brief, failure: "not_signed_in" },
        brief.title,
      ),
    ).toMatchObject({ kind: "failed", needsClaudeLogin: true });
    expect(
      ceoDialogView({ phase: "failed", taskId: "t1", brief, failure: "timeout" }, brief.title),
    ).toMatchObject({ kind: "failed", needsClaudeLogin: false });
  });

  it("confiée : message de succès", () => {
    expect(
      ceoDialogView(
        { phase: "assigned", taskId: "t1", brief, agentId: "camille", auto: true },
        brief.title,
      ),
    ).toMatchObject({ kind: "assigned" });
  });
});

describe("choix manuel dans l'équipe", () => {
  it("décrit chaque agent : rôle, bureau, projet, libre ou occupé", () => {
    expect(teamChoices([camille, boris])).toEqual([
      expect.objectContaining({
        agentId: "camille",
        name: "Camille",
        initial: "C",
        busy: false,
        detail: "Développeuse front · Studio Web · site · libre",
      }),
      expect.objectContaining({
        agentId: "boris",
        busy: true,
        detail: "Dév back · API · occupé(e)",
      }),
    ]);
  });
});

describe("« Modifier » la consigne reformulée", () => {
  it("envoie le texte modifié", () => {
    expect(editedPrompt({ reformulated: "Corrige.", description: "Sur mobile" }, "Autre.")).toBe(
      "Autre.",
    );
  });
  it("sans reformulation, une consigne identique à la description n'ajoute rien", () => {
    expect(editedPrompt({ reformulated: null, description: "Sur mobile" }, " Sur mobile ")).toBe(
      "",
    );
  });
  it("vider le champ retire la reformulation", () => {
    expect(editedPrompt({ reformulated: "Corrige.", description: "x" }, "  ")).toBe("");
  });
});

describe("décision dans le détail de la tâche", () => {
  const decision = {
    agentId: "camille",
    reason: "Elle fait du front.",
    reformulatedPrompt: null,
    source: "ceo" as const,
    decidedAt: 1,
  };

  it("Confiée par le CEO à Camille — Pourquoi : …", () => {
    expect(decisionTrace(decision, "Camille")).toEqual({
      headline: "Confiée par le CEO à Camille",
      reason: "Pourquoi : Elle fait du front.",
      prompt: null,
    });
  });

  it("montre la consigne reformulée si présente", () => {
    expect(decisionTrace({ ...decision, reformulatedPrompt: "Corrige." }, "Camille")).toMatchObject(
      {
        prompt: "Corrige.",
      },
    );
  });

  it("agent disparu : « l'agent »", () => {
    expect(decisionTrace(decision, null).headline).toBe("Confiée par le CEO à l'agent");
  });

  it("un choix de l'utilisateur est dit comme tel", () => {
    expect(decisionTrace({ ...decision, source: "user" }, "Boris")).toEqual({
      headline: "Confiée par vous à Boris",
      reason: null,
      prompt: null,
    });
  });

  it("le texte de la justification ne décide pas : la source seule fait foi", () => {
    expect(decisionTrace({ ...decision, reason: USER_CHOICE_REASON }, "Boris")).toMatchObject({
      headline: "Confiée par le CEO à Boris",
    });
  });

  it("montre toujours la consigne reformulée si elle existe, même pour un choix de l'utilisateur", () => {
    const masked = { ...decision, source: "user" as const, reformulatedPrompt: "Fais X." };
    expect(decisionTrace(masked, "Boris")).toMatchObject({
      headline: "Confiée par vous à Boris",
      prompt: "Fais X.",
    });
  });
});

describe("annonce vocale quand la fenêtre du CEO est fermée", () => {
  it("proposition, embauche suggérée et échec sont annoncés ; le reste non", () => {
    expect(ceoAnnouncement(proposal())).toBe(
      "Le CEO a une proposition pour « Corriger le bouton de paiement ».",
    );
    expect(
      ceoAnnouncement({
        phase: "hire",
        taskId: "t1",
        brief,
        suggestedRole: "Designer UI",
        reason: "x",
      }),
    ).toBe("Le CEO suggère d'embaucher un(e) Designer UI pour « Corriger le bouton de paiement ».");
    expect(ceoAnnouncement({ phase: "failed", taskId: "t1", brief, failure: "timeout" })).toBe(
      `Le CEO n'a pas pu décider : ${ceoFailureMessage("timeout")}`,
    );
    expect(ceoAnnouncement(thinking)).toBeNull();
    expect(
      ceoAnnouncement({ phase: "assigned", taskId: "t1", brief, agentId: "camille", auto: true }),
    ).toBeNull();
  });
});
