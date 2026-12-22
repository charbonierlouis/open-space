import type { CeoChatContext, CeoChatRequest } from "../domain/ceo/chat/ceo-chat-request";

/** Contexte minimal : un bureau, deux agents (l'un dans un autre bureau), une tâche, une routine. */
export function chatContext(over: Partial<CeoChatContext> = {}): CeoChatContext {
  return {
    now: 1_700_000_000_000,
    timeZone: "Europe/Paris",
    offices: [
      { officeId: "o1", name: "Studio", project: "web" },
      { officeId: "o2", name: "Labo", project: "" },
    ],
    team: [
      {
        agentId: "a1",
        name: "Ada",
        role: "Dév front",
        officeId: "o1",
        officeName: "Studio",
        project: "web",
        busy: false,
      },
      {
        agentId: "a2",
        name: "Linus",
        role: "Dév back",
        officeId: "o2",
        officeName: "Labo",
        project: "",
        busy: true,
      },
    ],
    tasks: [
      {
        taskId: "t1",
        title: "Corriger le bouton",
        status: "in_progress",
        officeId: "o1",
        agentId: "a1",
        failed: false,
      },
      {
        taskId: "t2",
        title: "Écrire la doc",
        status: "backlog",
        officeId: "o2",
        agentId: null,
        failed: false,
      },
    ],
    tasksTruncated: false,
    routines: [
      {
        routineId: "r1",
        title: "Rapport du lundi",
        active: true,
        officeId: "o1",
        assigneeName: "Ada",
        scheduleLabel: "Chaque lundi à 9 h",
        nextRunAt: 1_700_100_000_000,
      },
    ],
    routinesTruncated: false,
    ...over,
  };
}

/** Contexte v31 : une place libre en o1, o2 plein, deux profils recrutables. */
export function recruitmentContext(over: Partial<CeoChatContext> = {}): CeoChatContext {
  return chatContext({
    offices: [
      { officeId: "o1", name: "Studio", project: "web", seats: 4, headcount: 1 },
      { officeId: "o2", name: "Labo", project: "", seats: 1, headcount: 1 },
    ],
    recruitableProfiles: [
      { profileId: "reviewer", role: "Relecteur" },
      { profileId: "database-expert", role: "Expert base de données" },
    ],
    ...over,
  });
}

export function chatRequest(over: Partial<CeoChatRequest> = {}): CeoChatRequest {
  return {
    requestId: "m1",
    message: "Où en est-on ?",
    history: [],
    summary: "",
    context: chatContext(),
    model: "",
    ...over,
  };
}
