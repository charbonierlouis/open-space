import { describe, expect, it, vi } from "vitest";
import { USER_CHOICE_REASON } from "../../domain/ceo-decision";
import {
  fromAgent,
  fromOffice,
  fromTask,
  fromTool,
  fromWorkflow,
  fromWorkflowRun,
  toAgent,
  toOffice,
  toTask,
  toTool,
  toWorkflow,
  toWorkflowRun,
} from "./mappers";
import { workflowFixture, workflowRunFixture } from "../../../../testing/organisation-fixtures";

const row = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "standard",
  name: "Studio",
  workingDirectory: "apps/web",
  seats: 4,
  slotX: 1,
  slotY: -2,
  ambiance: "garden",
  toolAccess: { mode: "inherit" } as const,
  guidelines: [],
  createdAt: new Date(10),
  updatedAt: new Date(20),
};

describe("toOffice (ligne → entité)", () => {
  it("lit l'emplacement et l'ambiance", () => {
    expect(toOffice(row)).toMatchObject({ slot: { x: 1, y: -2 }, ambiance: "garden" });
  });

  it("affiche « Parquet clair » pour une ambiance inconnue en base, avec une trace (#439)", () => {
    const trace = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(toOffice({ ...row, ambiance: "marbre" }).ambiance).toBe("light_wood");
    expect(trace).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/ambiance.*marbre/i));

    trace.mockRestore();
  });
});

describe("consignes du bureau (ligne ⇄ entité, #445)", () => {
  const guidelines = [{ id: "g-1", text: "TDD obligatoire" }];

  it("lit et écrit les consignes, sans partager la liste", () => {
    const office = toOffice({ ...row, guidelines });
    expect(office.guidelines).toEqual(guidelines);
    expect(office.guidelines).not.toBe(guidelines);
    expect(fromOffice(office).guidelines).toEqual(guidelines);
  });

  it.each([
    null,
    "TDD",
    {},
    [null],
    ["TDD"],
    [{ id: "g-1" }],
    [{ id: 1, text: "TDD" }],
    [{ id: "g-1", text: "TDD", extra: true }],
  ])("échoue explicitement sur des consignes illisibles en base (%j)", (raw) => {
    expect(() => toOffice({ ...row, guidelines: raw as never })).toThrow(/consignes/i);
  });
});

describe("type du bureau (ligne ⇄ entité)", () => {
  it("lit le type et l'écrit tel quel", () => {
    expect(toOffice(row).kind).toBe("standard");
    const ceo = toOffice({ ...row, kind: "ceo" });
    expect(ceo.kind).toBe("ceo");
    expect(fromOffice(ceo).kind).toBe("ceo");
  });

  it("échoue explicitement sur un type inconnu en base", () => {
    expect(() => toOffice({ ...row, kind: "chef" })).toThrow(/bureau.*chef/i);
  });
});

const taskRow = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Écrire",
  description: "",
  status: "todo",
  officeId: row.id,
  agentId: null,
  groupId: null,
  result: null,
  resultTruncated: false,
  failure: null,
  usage: null,
  attemptId: null,
  attemptClaimedAt: null,
  feedback: null,
  reviewedResult: null,
  reviewedResultTruncated: false,
  pausedAt: null,
  pendingQuestion: null,
  exchanges: [],
  ceoDecision: null,
  routineId: null,
  routineDueAt: null,
  routineManual: false,
  createdByAgentId: null,
  createdByAgentSourceTaskId: null,
  createdByAgentDepth: null,
  createdByAgentRequestId: null,
  completedAt: null,
  createdAt: new Date(10),
  updatedAt: new Date(20),
};

describe("tâche : décision du CEO (ligne ⇄ entité)", () => {
  const ceoDecision = {
    agentId: "agent-1",
    reason: "Elle connaît le front.",
    reformulatedPrompt: "Corrige le bouton.",
    source: "ceo" as const,
    decidedAt: 30,
  };

  it("lit et écrit la décision (null quand la tâche n'est pas passée par le CEO)", () => {
    expect(toTask(taskRow)).toMatchObject({ ceoDecision: null });
    const task = toTask({ ...taskRow, ceoDecision });
    expect(task.ceoDecision).toEqual(ceoDecision);
    expect(fromTask(task)).toMatchObject({ ceoDecision });
    expect(fromTask({ ...task, ceoDecision: null })).toMatchObject({ ceoDecision: null });
  });

  it("une trace enregistrée sans source est lue « ceo », ou « user » si c'est le choix manuel sans consigne", () => {
    const { source: _source, ...legacy } = ceoDecision;
    expect(toTask({ ...taskRow, ceoDecision: legacy as never }).ceoDecision).toMatchObject({
      source: "ceo",
    });
    const manual = { ...legacy, reason: USER_CHOICE_REASON, reformulatedPrompt: null };
    expect(toTask({ ...taskRow, ceoDecision: manual as never }).ceoDecision).toMatchObject({
      source: "user",
    });
    const masked = { ...manual, reformulatedPrompt: "Fais X." };
    expect(toTask({ ...taskRow, ceoDecision: masked as never }).ceoDecision).toMatchObject({
      source: "ceo",
    });
  });
});

describe("tâche : retour de relecture et backlog (ligne ⇄ entité)", () => {
  it("lit et écrit le retour de relecture (null quand il n'y en a pas)", () => {
    expect(toTask(taskRow)).toMatchObject({ feedback: null });
    const task = toTask({ ...taskRow, feedback: "Reprends" });
    expect(task.feedback).toBe("Reprends");
    expect(fromTask(task)).toMatchObject({ feedback: "Reprends" });
    expect(fromTask({ ...task, feedback: null })).toMatchObject({ feedback: null });
  });

  it("lit et écrit le résultat relu (et sa troncature)", () => {
    expect(toTask(taskRow)).toMatchObject({ reviewedResult: null, reviewedResultTruncated: false });
    const task = toTask({ ...taskRow, reviewedResult: "avant", reviewedResultTruncated: true });
    expect(task).toMatchObject({ reviewedResult: "avant", reviewedResultTruncated: true });
    expect(fromTask(task)).toMatchObject({
      reviewedResult: "avant",
      reviewedResultTruncated: true,
    });
    expect(
      fromTask({ ...task, reviewedResult: null, reviewedResultTruncated: false }),
    ).toMatchObject({
      reviewedResult: null,
      reviewedResultTruncated: false,
    });
  });

  it("lit le statut backlog", () => {
    expect(toTask({ ...taskRow, status: "backlog" })).toMatchObject({ status: "backlog" });
  });
});

describe("tâche : tentative (ligne ⇄ entité)", () => {
  it("lit l'absence de tentative", () => {
    expect(toTask(taskRow)).toMatchObject({ attempt: null });
  });

  it("lit la tentative (identifiant et date en ms)", () => {
    const attemptId = "33333333-3333-4333-8333-333333333333";
    expect(toTask({ ...taskRow, attemptId, attemptClaimedAt: new Date(77) })).toMatchObject({
      attempt: { id: attemptId, claimedAt: 77 },
    });
  });

  it("écrit les colonnes de la tentative, et aucune colonne `attempt`", () => {
    const task = toTask({ ...taskRow, attemptId: "att", attemptClaimedAt: new Date(77) });
    const written = fromTask(task);
    expect(written).toMatchObject({ attemptId: "att", attemptClaimedAt: new Date(77) });
    expect(written).not.toHaveProperty("attempt");
    expect(fromTask({ ...task, attempt: null })).toMatchObject({
      attemptId: null,
      attemptClaimedAt: null,
    });
  });

  it("échoue explicitement si seule l'une des deux colonnes est renseignée", () => {
    expect(() => toTask({ ...taskRow, attemptId: "att" })).toThrow(/tentative/i);
    expect(() => toTask({ ...taskRow, attemptClaimedAt: new Date(1) })).toThrow(/tentative/i);
  });
});

describe("accès aux outils (ligne ⇄ entité) (#116)", () => {
  const explicit = { mode: "explicit", toolIds: ["docs", "browser"] } as const;
  const agentRow = {
    profileId: null,
    id: "44444444-4444-4444-8444-444444444444",
    kind: "hired",
    name: "Ada",
    role: "Dev",
    systemPrompt: "",
    allowedTools: ["Read"],
    toolApproval: "ask_always",
    requestableTools: null,
    connectorLevels: null,
    skillLevels: null,
    model: "",
    appearance: { color: "#112233" },
    officeId: row.id,
    toolAccess: { mode: "inherit" } as const,
    createdAt: new Date(10),
    updatedAt: new Date(20),
  };

  it("bureau : lit et écrit l'accès, sans partager la liste d'identifiants", () => {
    const office = toOffice({ ...row, toolAccess: explicit });
    expect(office.toolAccess).toEqual(explicit);
    const written = fromOffice(office);
    expect(written.toolAccess).toEqual(explicit);
    expect(written.toolAccess).not.toBe(office.toolAccess);
    expect(fromOffice(toOffice(row)).toolAccess).toEqual({ mode: "inherit" });
  });

  it("agent : les niveaux par connecteur hérités sont ignorés à la lecture et jamais écrits (#290)", () => {
    expect(toAgent(agentRow)).not.toHaveProperty("connectorLevels");
    const legacy = toAgent({ ...agentRow, connectorLevels: { jira: "auto" } });
    expect(legacy).not.toHaveProperty("connectorLevels");
    expect(fromAgent(legacy)).not.toHaveProperty("connectorLevels");
  });

  it("agent : niveaux par skill (#209) — NULL en base = absents, aller-retour sans partage", () => {
    expect(toAgent(agentRow)).not.toHaveProperty("skillLevels");
    const levels = { "jira-ticket-analysis": "auto", deploy: "never" } as const;
    const listed = toAgent({ ...agentRow, skillLevels: levels });
    expect(listed.skillLevels).toEqual(levels);
    expect(listed.skillLevels).not.toBe(levels);
    expect(fromAgent(listed).skillLevels).toEqual(levels);
    expect(fromAgent(listed).skillLevels).not.toBe(listed.skillLevels);
    expect(fromAgent(toAgent(agentRow)).skillLevels).toBeNull();
  });

  it("agent : ignore une skill mal nommée, un niveau inconnu ou un objet mal formé lu en base (#209)", () => {
    const bad = { deploy: "auto", lint: "toujours", "Mauvais Nom": "auto" } as never;
    expect(toAgent({ ...agentRow, skillLevels: bad }).skillLevels).toEqual({ deploy: "auto" });
    expect(toAgent({ ...agentRow, skillLevels: [] as never })).not.toHaveProperty("skillLevels");
  });

  it("agent : les outils à demander (#69) — NULL en base = absente, `{}` = liste vide", () => {
    expect(toAgent({ ...agentRow, requestableTools: null })).not.toHaveProperty("requestableTools");
    expect(toAgent({ ...agentRow, requestableTools: [] }).requestableTools).toEqual([]);
    const listed = toAgent({ ...agentRow, requestableTools: ["Edit"] });
    expect(listed.requestableTools).toEqual(["Edit"]);
    expect(fromAgent(listed).requestableTools).toEqual(["Edit"]);
    expect(fromAgent(listed).requestableTools).not.toBe(listed.requestableTools);
    expect(fromAgent(toAgent({ ...agentRow, requestableTools: null })).requestableTools).toBeNull();
    expect(fromAgent(toAgent({ ...agentRow, requestableTools: [] })).requestableTools).toEqual([]);
  });

  it("agent : lit et écrit l'accès", () => {
    const agent = toAgent({ ...agentRow, toolAccess: explicit });
    expect(agent.toolAccess).toEqual(explicit);
    expect(fromAgent(agent).toolAccess).toEqual(explicit);
  });

  it.each([
    null,
    {},
    { mode: "all" },
    { mode: "explicit" },
    { mode: "explicit", toolIds: "docs" },
    { mode: "explicit", toolIds: [1] },
    { mode: "inherit", toolIds: ["docs"] },
  ])("échoue explicitement sur un accès illisible en base : %j", (toolAccess) => {
    expect(() => toOffice({ ...row, toolAccess: toolAccess as never })).toThrow(
      /accès aux outils/i,
    );
    expect(() => toAgent({ ...agentRow, toolAccess: toolAccess as never })).toThrow(
      /accès aux outils/i,
    );
  });

  it("outil : ligne ⇄ entité, les colonnes vides ne deviennent pas des champs", () => {
    const pluginRow = {
      id: "outils",
      kind: "plugin",
      name: "Outils",
      transport: null,
      url: null,
      command: null,
      path: "plugins/outils",
    };
    const tool = toTool(pluginRow);
    expect(tool).toEqual({ id: "outils", kind: "plugin", name: "Outils", path: "plugins/outils" });
    expect(fromTool(tool!)).toEqual(pluginRow);
  });

  it("outil : une ligne connecteur héritée (#290) est ignorée, sans lever", () => {
    const connectorRow = {
      id: "gh",
      kind: "connector",
      name: "GitHub",
      transport: "stdio",
      url: null,
      command: "npx server",
      path: null,
    };
    expect(toTool(connectorRow)).toBeNull();
    expect(toTool({ ...connectorRow, transport: "ws" })).toBeNull();
  });

  it("outil : échoue explicitement sur un type inconnu", () => {
    const base = {
      id: "x",
      kind: "plugin",
      name: "X",
      transport: null,
      url: null,
      command: null,
      path: "p",
    };
    expect(() => toTool({ ...base, kind: "skill" })).toThrow(/outil.*skill/i);
  });

  it("outil : la ligne écrite ne porte ni transport, ni adresse, ni commande", () => {
    expect(fromTool({ id: "browser", kind: "browser", name: "Navigateur" })).toEqual({
      id: "browser",
      kind: "browser",
      name: "Navigateur",
      transport: null,
      url: null,
      command: null,
      path: null,
    });
  });
});

describe("tâche : créée par un agent (ligne ⇄ entité, #212)", () => {
  const stored = {
    createdByAgentId: "33333333-3333-4333-8333-333333333333",
    createdByAgentSourceTaskId: "44444444-4444-4444-8444-444444444444",
    createdByAgentDepth: 1,
    createdByAgentRequestId: "req-1",
  };
  const entity = {
    agentId: "33333333-3333-4333-8333-333333333333",
    sourceTaskId: "44444444-4444-4444-8444-444444444444",
    depth: 1,
    requestId: "req-1",
  };

  it("lit la trace, nulle pour une tâche ordinaire", () => {
    expect(toTask(taskRow).createdByAgent).toBeNull();
    expect(toTask({ ...taskRow, ...stored }).createdByAgent).toEqual(entity);
  });

  it("écrit les quatre colonnes, ou aucune", () => {
    expect(fromTask({ ...toTask(taskRow), createdByAgent: entity })).toMatchObject(stored);
    expect(fromTask(toTask(taskRow))).toMatchObject({
      createdByAgentId: null,
      createdByAgentSourceTaskId: null,
      createdByAgentDepth: null,
      createdByAgentRequestId: null,
    });
  });

  it("n'expose pas la trace comme champ de la ligne", () => {
    expect(fromTask({ ...toTask(taskRow), createdByAgent: entity })).not.toHaveProperty(
      "createdByAgent",
    );
  });

  it("échoue explicitement sur une trace incohérente en base", () => {
    expect(() => toTask({ ...taskRow, ...stored, createdByAgentRequestId: null })).toThrow(
      /créée par un agent/i,
    );
  });
});

describe("workflow : créé par un agent (ligne ⇄ entité, #213)", () => {
  const stored = {
    createdByAgentId: "33333333-3333-4333-8333-333333333333",
    createdByAgentSourceTaskId: "44444444-4444-4444-8444-444444444444",
    createdByAgentRequestId: "req-1",
  };
  const entity = {
    agentId: "33333333-3333-4333-8333-333333333333",
    sourceTaskId: "44444444-4444-4444-8444-444444444444",
    requestId: "req-1",
  };
  const plain = fromWorkflow(workflowFixture());

  it("lit la trace, nulle pour un workflow ordinaire", () => {
    expect(toWorkflow({ ...plain, ...nullTrace() }).createdByAgent).toBeNull();
    expect(toWorkflow({ ...plain, ...stored }).createdByAgent).toEqual(entity);
  });

  it("écrit les trois colonnes, ou aucune, sans exposer la trace comme champ de la ligne", () => {
    const written = fromWorkflow(workflowFixture({ createdByAgent: entity }));
    expect(written).toMatchObject(stored);
    expect(written).not.toHaveProperty("createdByAgent");
    expect(fromWorkflow(workflowFixture())).toMatchObject(nullTrace());
  });

  it("échoue explicitement sur une trace incohérente en base", () => {
    expect(() => toWorkflow({ ...plain, ...stored, createdByAgentRequestId: null })).toThrow(
      /créé par un agent/i,
    );
  });

  function nullTrace() {
    return {
      createdByAgentId: null,
      createdByAgentSourceTaskId: null,
      createdByAgentRequestId: null,
    };
  }
});

describe("exécution de workflow : lancée par un agent (ligne ⇄ entité, #213)", () => {
  const stored = {
    startedByAgentId: "33333333-3333-4333-8333-333333333333",
    startedByAgentSourceTaskId: "44444444-4444-4444-8444-444444444444",
    startedByAgentRequestId: "req-1",
  };
  const entity = {
    agentId: "33333333-3333-4333-8333-333333333333",
    sourceTaskId: "44444444-4444-4444-8444-444444444444",
    requestId: "req-1",
  };
  const plain = fromWorkflowRun(workflowRunFixture());
  const none = {
    startedByAgentId: null,
    startedByAgentSourceTaskId: null,
    startedByAgentRequestId: null,
  };

  it("lit la trace, nulle pour une exécution ordinaire", () => {
    expect(toWorkflowRun({ ...plain, ...none }).startedByAgent).toBeNull();
    expect(toWorkflowRun({ ...plain, ...stored }).startedByAgent).toEqual(entity);
  });

  it("écrit les trois colonnes, ou aucune", () => {
    const written = fromWorkflowRun(workflowRunFixture({ startedByAgent: entity }));
    expect(written).toMatchObject(stored);
    expect(written).not.toHaveProperty("startedByAgent");
    expect(fromWorkflowRun(workflowRunFixture())).toMatchObject(none);
  });

  it("échoue explicitement sur une trace incohérente en base", () => {
    expect(() => toWorkflowRun({ ...plain, ...stored, startedByAgentSourceTaskId: null })).toThrow(
      /lancée par un agent/i,
    );
  });
});
