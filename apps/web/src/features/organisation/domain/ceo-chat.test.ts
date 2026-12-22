import {
  MAX_CEO_CHAT_HISTORY_MESSAGES,
  MAX_CEO_CHAT_OFFICES,
  MAX_CEO_CHAT_ROUTINES,
  MAX_CEO_CHAT_SUMMARY_LENGTH,
  MAX_CEO_CHAT_TASKS,
  MAX_CEO_CHAT_TURN_LENGTH,
  CEO_CHAT_FAILURE_REASONS,
} from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import {
  agentFixture,
  conversationMessageFixture,
  officeFixture,
  routineFixture,
  taskFixture,
} from "../../../testing/organisation-fixtures";
import {
  buildChatContext,
  composeChatRequest,
  describeChatFailure,
  fitToCommandBudget,
  toHistory,
  type ChatContext,
  type ChatRequest,
} from "./ceo-chat";
import type { ConversationMessage } from "./conversation";
import type { TaskView } from "./task";

const message = (seq: number, override: Partial<ConversationMessage> = {}) =>
  conversationMessageFixture({
    id: `m-${seq}`,
    seq,
    author: seq % 2 === 1 ? "user" : "ceo",
    content: `Message ${seq}`,
    ...override,
  });

describe("toHistory : l'historique envoyé au CEO", () => {
  it("traduit content en text, du plus ancien au plus récent", () => {
    expect(toHistory([message(1), message(2)])).toEqual([
      { author: "user", text: "Message 1" },
      { author: "ceo", text: "Message 2" },
    ]);
  });

  it("rappelle une proposition et son sort (outcome)", () => {
    const proposal = {
      task: {
        title: "Page FAQ",
        description: null,
        officeId: "o",
        agentId: "camille",
        reason: "r",
      },
    };
    const history = toHistory([
      message(2, { proposal: { ...proposal, decision: { status: "pending" } } }),
      message(4, {
        proposal: { ...proposal, decision: { status: "accepted", taskId: "t", at: 9 } },
      }),
      message(6, { proposal: { ...proposal, decision: { status: "declined", at: 9 } } }),
    ]);
    expect(history.map((turn) => turn.proposal)).toEqual([
      { title: "Page FAQ", agentId: "camille", outcome: "pending" },
      { title: "Page FAQ", agentId: "camille", outcome: "accepted" },
      { title: "Page FAQ", agentId: "camille", outcome: "declined" },
    ]);
  });

  it('rappelle une proposition de routine avec kind: "routine" (jamais pour une tâche)', () => {
    const routine = {
      title: "Rapport hebdomadaire",
      description: null,
      officeId: "o",
      agentId: "camille",
      schedule: { kind: "weekly", days: [1], time: { hour: 9, minute: 0 } },
      timeZone: "Europe/Paris",
      reason: "r",
    } as const;
    const history = toHistory([
      message(2, { proposal: { routine, decision: { status: "pending" } } }),
      message(4, {
        proposal: { routine, decision: { status: "accepted", routineId: "ro-1", at: 9 } },
      }),
      message(6, { proposal: { routine, decision: { status: "declined", at: 9 } } }),
    ]);
    expect(history.map((turn) => turn.proposal)).toEqual([
      { title: "Rapport hebdomadaire", agentId: "camille", outcome: "pending", kind: "routine" },
      { title: "Rapport hebdomadaire", agentId: "camille", outcome: "accepted", kind: "routine" },
      { title: "Rapport hebdomadaire", agentId: "camille", outcome: "declined", kind: "routine" },
    ]);
  });

  it("garde au plus les MAX_CEO_CHAT_HISTORY_MESSAGES derniers et borne chaque texte", () => {
    const many = Array.from({ length: 30 }, (_, i) => message(i + 1));
    const history = toHistory(many);
    expect(history).toHaveLength(MAX_CEO_CHAT_HISTORY_MESSAGES);
    expect(history[0]?.text).toBe("Message 19");
    const long = toHistory([message(1, { content: "x".repeat(5_000) })]);
    expect(long[0]?.text).toHaveLength(MAX_CEO_CHAT_TURN_LENGTH);
  });
});

describe("buildChatContext : les données de l'entreprise lues par le CEO", () => {
  const offices = [
    officeFixture({ id: "ceo-office", kind: "ceo", name: "Bureau du CEO", workingDirectory: "" }),
    officeFixture({ id: "studio", name: "Studio", workingDirectory: "site-vitrine" }),
  ];
  const team = [
    {
      agentId: "camille",
      name: "Camille",
      role: "Dév front",
      officeId: "studio",
      officeName: "Studio",
      project: "site-vitrine",
      busy: false,
    },
    {
      agentId: "fantome",
      name: "Fantôme",
      role: "Dév",
      officeId: "disparu",
      officeName: "Disparu",
      project: "",
      busy: false,
    },
  ];
  const agents = [
    agentFixture({ id: "camille", name: "Camille" }),
    agentFixture({ id: "ceo", name: "CEO", kind: "ceo" }),
  ];
  const input = (override: Partial<Parameters<typeof buildChatContext>[0]> = {}) => ({
    now: 1_000,
    timeZone: "Europe/Paris",
    offices,
    team,
    agents,
    tasks: [] as TaskView[],
    routines: [],
    ...override,
  });

  it("décrit les bureaux et ne garde que l'équipe dont le bureau est connu", () => {
    const context = buildChatContext(input());
    expect(context.offices).toEqual([
      { officeId: "ceo-office", name: "Bureau du CEO", project: "" },
      { officeId: "studio", name: "Studio", project: "site-vitrine", seats: 3, headcount: 0 },
    ]);
    expect(context.team.map((member) => member.agentId)).toEqual(["camille"]);
    expect(context).toMatchObject({ now: 1_000, timeZone: "Europe/Paris" });
  });

  it("met les tâches non terminées d'abord, puis les plus récemment modifiées", () => {
    const tasks = [
      taskFixture({ id: "done-old", status: "done", updatedAt: 1 }),
      taskFixture({ id: "todo-old", status: "todo", updatedAt: 2 }),
      taskFixture({ id: "done-new", status: "done", updatedAt: 9 }),
      taskFixture({ id: "review-new", status: "review", updatedAt: 8 }),
    ];
    expect(buildChatContext(input({ tasks })).tasks.map((task) => task.taskId)).toEqual([
      "review-new",
      "todo-old",
      "done-new",
      "done-old",
    ]);
  });

  it("reporte les listes tronquées en amont : tasksTruncated et routinesTruncated restent vrais", () => {
    const base = {
      now: 1,
      timeZone: "UTC",
      offices: [],
      team: [],
      agents: [],
      tasks: [],
      routines: [],
    };
    expect(buildChatContext(base)).toMatchObject({
      tasksTruncated: false,
      routinesTruncated: false,
    });
    expect(
      buildChatContext({ ...base, tasksTruncated: true, routinesTruncated: true }),
    ).toMatchObject({ tasksTruncated: true, routinesTruncated: true });
  });

  it("réduit une tâche à ses métadonnées, avec l'échec de la dernière tentative", () => {
    const failing = taskFixture({
      id: "t",
      title: "Corriger",
      description: "Secret de la consigne",
      status: "todo",
      officeId: "studio",
      agentId: "camille",
      result: "Résultat produit par un agent",
      failure: { kind: "failed", reason: "execution_error", message: "boum" },
    });
    const context = buildChatContext(
      input({ tasks: [failing, taskFixture({ id: "b", agentId: null, status: "backlog" })] }),
    );
    expect(context.tasks[0]).toEqual({
      taskId: "t",
      title: "Corriger",
      status: "todo",
      officeId: "studio",
      agentId: "camille",
      failed: true,
    });
    expect(context.tasks[1]).toMatchObject({ taskId: "b", agentId: null, failed: false });
    expect(JSON.stringify(context)).not.toContain("Secret de la consigne");
    expect(JSON.stringify(context)).not.toContain("Résultat produit");
  });

  it("plafonne les listes et le signale (tasksTruncated, routinesTruncated)", () => {
    const tasks = Array.from({ length: MAX_CEO_CHAT_TASKS + 5 }, (_, i) =>
      taskFixture({ id: `t-${i}`, updatedAt: i }),
    );
    const routines = Array.from({ length: MAX_CEO_CHAT_ROUTINES + 1 }, (_, i) =>
      routineFixture({ id: `r-${i}` }),
    );
    const many = Array.from({ length: MAX_CEO_CHAT_OFFICES + 3 }, (_, i) =>
      officeFixture({ id: `o-${i}`, name: `Bureau ${i}` }),
    );
    const context = buildChatContext(input({ tasks, routines, offices: many, team: [] }));
    expect(context.tasks).toHaveLength(MAX_CEO_CHAT_TASKS);
    expect(context.tasksTruncated).toBe(true);
    expect(context.routines).toHaveLength(MAX_CEO_CHAT_ROUTINES);
    expect(context.routinesTruncated).toBe(true);
    expect(context.offices).toHaveLength(MAX_CEO_CHAT_OFFICES);
    expect(buildChatContext(input()).tasksTruncated).toBe(false);
  });

  it("décrit les routines : planning lisible, prochaine échéance seulement si active, jamais la consigne", () => {
    const context = buildChatContext(
      input({
        routines: [
          routineFixture({
            id: "r1",
            title: "Rapport",
            assignee: { kind: "agent", agentId: "camille" },
            nextDueAt: 5_000,
            description: "Consigne secrète",
          }),
          routineFixture({
            id: "r2",
            title: "En pause",
            status: "paused",
            nextDueAt: 6_000,
            assignee: { kind: "ceo" },
          }),
          routineFixture({
            id: "r3",
            title: "Flux",
            assignee: { kind: "workflow", workflowId: "w" },
          }),
          routineFixture({
            id: "r4",
            title: "Inconnu",
            assignee: { kind: "agent", agentId: "parti" },
          }),
        ],
      }),
    );
    const [r1, r2, r3, r4] = context.routines;
    expect(r1).toMatchObject({
      routineId: "r1",
      title: "Rapport",
      active: true,
      assigneeName: "Camille",
      nextRunAt: 5_000,
    });
    expect(r1?.scheduleLabel).toMatch(/lundi/i);
    expect(r2).toMatchObject({ active: false, nextRunAt: null, assigneeName: "CEO" });
    expect(r3?.assigneeName).toBe("Workflow");
    expect(r4?.assigneeName).toBe("Agent retiré");
    expect(JSON.stringify(context)).not.toContain("Consigne secrète");
  });

  it("borne les titres (200) et les autres textes (255), et un fuseau invalide devient UTC", () => {
    const context = buildChatContext(
      input({
        tasks: [taskFixture({ title: "t".repeat(300) })],
        offices: [officeFixture({ id: "studio", name: "n".repeat(300) })],
        timeZone: "pas un fuseau!",
      }),
    );
    expect(context.tasks[0]?.title).toHaveLength(200);
    expect(context.offices[0]?.name).toHaveLength(255);
    expect(context.timeZone).toBe("UTC");
  });
});

describe("composeChatRequest : la requête ceo.message", () => {
  const chat = (): ChatContext =>
    buildChatContext({
      now: 1,
      timeZone: "UTC",
      offices: [],
      team: [],
      agents: [],
      tasks: [],
      routines: [],
    });
  const window = (messages: ConversationMessage[], summary: string | null = null) => ({
    conversationId: "conv-1",
    summary,
    messages,
  });

  it("sépare le nouveau message de l'historique (les messages qui le précèdent) et passe le résumé", () => {
    const request = composeChatRequest({
      requestId: "req-1",
      messageId: "m-3",
      window: window([message(1), message(2), message(3)], "Utilisateur : bonjour"),
      context: chat(),
      model: "sonnet",
      fits: () => true,
    });
    expect(request).toMatchObject({
      requestId: "req-1",
      message: "Message 3",
      history: [
        { author: "user", text: "Message 1" },
        { author: "ceo", text: "Message 2" },
      ],
      summary: "Utilisateur : bonjour",
      model: "sonnet",
    });
  });

  it("ignore les messages postérieurs au message renvoyé et borne le résumé", () => {
    const request = composeChatRequest({
      requestId: "req-1",
      messageId: "m-1",
      window: window([message(1), message(2)], "s".repeat(5_000)),
      context: chat(),
      model: "",
      fits: () => true,
    });
    expect(request?.history).toEqual([]);
    expect(request?.summary).toHaveLength(MAX_CEO_CHAT_SUMMARY_LENGTH);
  });

  it("sans résumé, envoie une chaîne vide ; message introuvable : rien à envoyer", () => {
    expect(
      composeChatRequest({
        requestId: "r",
        messageId: "m-1",
        window: window([message(1)]),
        context: chat(),
        model: "",
        fits: () => true,
      })?.summary,
    ).toBe("");
    expect(
      composeChatRequest({
        requestId: "r",
        messageId: "absent",
        window: window([message(1)]),
        context: chat(),
        model: "",
        fits: () => true,
      }),
    ).toBeNull();
  });

  it("fait tenir la requête selon le prédicat `fits` fourni (la mesure n'est pas du domaine)", () => {
    const request = composeChatRequest({
      requestId: "r",
      messageId: "m-5",
      window: window([1, 2, 3, 4, 5].map((seq) => message(seq))),
      context: chat(),
      model: "",
      fits: (candidate) => candidate.history.length <= 2,
    });
    expect(request?.history.map((turn) => turn.text)).toEqual(["Message 3", "Message 4"]);
  });
});

describe("fitToCommandBudget : l'ordre de retrait quand la commande est trop grosse", () => {
  const request = (): ChatRequest => ({
    requestId: "req",
    message: "Bonjour",
    history: Array.from({ length: 6 }, (_, i) => ({
      author: i % 2 === 0 ? ("user" as const) : ("ceo" as const),
      text: `tour ${i}`,
    })),
    summary: "",
    model: "",
    context: {
      now: 1,
      timeZone: "UTC",
      offices: [],
      team: [],
      tasks: [
        ...["a", "b"].map((id) => ({
          taskId: id,
          title: `Ouverte ${id}`,
          status: "todo" as const,
          officeId: "o",
          agentId: null,
          failed: false,
        })),
        ...["c", "d"].map((id) => ({
          taskId: id,
          title: `Terminée ${id}`,
          status: "done" as const,
          officeId: "o",
          agentId: null,
          failed: false,
        })),
      ],
      tasksTruncated: false,
      routines: [],
      routinesTruncated: false,
    },
  });
  /** Une mesure sans rapport avec le transport : un message d'historique ou une tâche pèse 1. */
  const weight = (r: ChatRequest) => r.history.length + r.context.tasks.length;
  const within = (max: number) => (r: ChatRequest) => weight(r) <= max;

  it("ne touche à rien quand la requête tient", () => {
    const original = request();
    expect(fitToCommandBudget(original, () => true)).toEqual(original);
  });

  it("retire d'abord les plus anciens messages de l'historique", () => {
    const original = request();
    const fitted = fitToCommandBudget(original, within(7));
    expect(fitted.history).toEqual(original.history.slice(3));
    expect(fitted.context.tasks).toEqual(original.context.tasks);
    expect(fitted.context.tasksTruncated).toBe(false);
  });

  it("puis les tâches terminées (les plus anciennes d'abord), en signalant tasksTruncated", () => {
    const fitted = fitToCommandBudget(request(), within(3));
    expect(fitted.history).toEqual([]);
    expect(fitted.context.tasks.map((task) => task.taskId)).toEqual(["a", "b", "c"]);
    expect(fitted.context.tasksTruncated).toBe(true);
  });

  it("ne retire jamais une tâche non terminée", () => {
    const fitted = fitToCommandBudget(request(), () => false);
    expect(fitted.context.tasks.map((task) => task.taskId)).toEqual(["a", "b"]);
    expect(fitted.history).toEqual([]);
  });
});

describe("describeChatFailure : un message clair pour chaque raison", () => {
  it("couvre toutes les raisons du protocole, avec une action possible", () => {
    for (const reason of CEO_CHAT_FAILURE_REASONS) {
      const failure = describeChatFailure(reason);
      expect(failure.message.length).toBeGreaterThan(10);
      expect(failure.canRetry).toBe(true);
    }
    expect(describeChatFailure("usage_limit").message).toMatch(/limite/i);
    // Une place abandonnée compte jusqu'à 10 s côté bridge : le texte reste neutre (ni « déjà en train de
    // répondre », ni « trop d'onglets »).
    expect(describeChatFailure("ceo_busy").message).toMatch(/occupé/i);
    expect(describeChatFailure("ceo_busy").message).not.toMatch(/déjà|onglet/i);
    expect(describeChatFailure("timeout").message).toMatch(/trop de temps/i);
  });

  it("Claude non connecté (#216) : le dit en mots simples, jamais l'erreur brute, et se renvoie", () => {
    const failure = describeChatFailure("not_signed_in");
    expect(failure.message).toMatch(/Claude n'est pas connecté/);
    expect(failure.message).not.toMatch(/not logged in/i);
    expect(failure.canRetry).toBe(true);
  });
});

describe("recrutement proposé par le CEO (#302)", () => {
  const recruitment = {
    profileId: "reviewer",
    jobTitle: "Relectrice de code",
    officeId: "studio",
    reason: "r",
  };
  const pending = { recruitment, decision: { status: "pending" } } as const;

  it("l'historique le rappelle dans le texte, jamais en `proposal` (le contrat exige un agent)", () => {
    const history = toHistory([
      message(2, { content: "Je propose.", proposal: pending }),
      message(4, {
        content: "",
        proposal: { recruitment, decision: { status: "declined", at: 9 } },
      }),
    ]);
    expect(history).toEqual([
      {
        author: "ceo",
        text: "Je propose.\n[recrutement proposé « Relectrice de code » : en attente]",
      },
      { author: "ceo", text: "[recrutement proposé « Relectrice de code » : refusé]" },
    ]);
  });

  it("un texte à la borne garde son rappel, sans dépasser le protocole", () => {
    const [turn] = toHistory([
      message(2, { content: "x".repeat(MAX_CEO_CHAT_TURN_LENGTH), proposal: pending }),
    ]);
    expect(turn?.text).toHaveLength(MAX_CEO_CHAT_TURN_LENGTH);
    expect(turn?.text).toContain("[recrutement proposé");
  });

  it("le contexte porte places et effectif (sauf bureau du CEO) et les profils non embauchés", () => {
    const context = buildChatContext({
      now: 1,
      timeZone: "UTC",
      offices: [
        officeFixture({ id: "ceo-office", kind: "ceo" }),
        officeFixture({ id: "studio", seats: 4 }),
      ],
      team: [],
      agents: [
        agentFixture({ id: "ceo", kind: "ceo", officeId: "ceo-office" }),
        agentFixture({ id: "rose", officeId: "studio", profileId: "reviewer" }),
      ],
      tasks: [],
      routines: [],
    });
    expect(context.offices[0]).not.toHaveProperty("seats");
    expect(context.offices[0]).not.toHaveProperty("headcount");
    expect(context.offices[1]).toMatchObject({ seats: 4, headcount: 1 });
    const ids = context.recruitableProfiles?.map((profile) => profile.profileId);
    expect(ids).toContain("frontend-developer");
    expect(ids).not.toContain("reviewer");
    expect(context.recruitableProfiles?.[0]).toEqual({
      profileId: "frontend-developer",
      role: "Développeuse de sites et d'applis",
    });
  });
});
