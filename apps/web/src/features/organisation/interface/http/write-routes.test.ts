import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import type { OrganisationHttpDeps } from "./deps";
import * as handlers from "./handlers";
import { MAX_REQUEST_BODY_BYTES } from "./read-json-body";
import { createHttpWorld } from "./testing/http-world";

// Chaque route d'écriture avec corps (#123) : forme validée (clé inconnue, JSON invalide, type de
// contenu), corps plafonné (413), le tout AVANT toute écriture. Le garde-fou des routes
// (`route-guard.test.ts`) garantit qu'aucune route n'échappe à `handle()`.

const ID = "20000000-0000-4000-8000-000000000000" as Id;

type Run = (deps: OrganisationHttpDeps, request: Request) => Promise<Response>;

/** Une ligne par route d'écriture qui lit un corps : `[route, handler, corps minimal valide]`. */
const WRITE_ROUTES: [string, string, string, Run][] = [
  ["POST /api/offices", "POST", "/api/offices", (d, r) => handlers.createOffice(r, d)],
  [
    "PATCH /api/offices/:id",
    "PATCH",
    `/api/offices/${ID}`,
    (d, r) => handlers.updateOffice(r, d, { officeId: ID }),
  ],
  ["POST /api/catalogue", "POST", "/api/catalogue", (d, r) => handlers.createCustomProfile(r, d)],
  ["POST /api/agents", "POST", "/api/agents", (d, r) => handlers.createAgent(r, d)],
  [
    "PATCH /api/agents/:id",
    "PATCH",
    `/api/agents/${ID}`,
    (d, r) => handlers.updateAgent(r, d, { agentId: ID }),
  ],
  [
    "POST /api/company/tools",
    "POST",
    "/api/company/tools",
    (d, r) => handlers.addCompanyTool(r, d),
  ],
  [
    "PUT /api/offices/:id/tools",
    "PUT",
    `/api/offices/${ID}/tools`,
    (d, r) => handlers.setOfficeToolAccess(r, d, { officeId: ID }),
  ],
  [
    "POST /api/offices/:id/guidelines",
    "POST",
    `/api/offices/${ID}/guidelines`,
    (d, r) => handlers.addOfficeGuideline(r, d, { officeId: ID }),
  ],
  [
    "PATCH /api/offices/:id/guidelines/:id",
    "PATCH",
    `/api/offices/${ID}/guidelines/${ID}`,
    (d, r) => handlers.reviseOfficeGuideline(r, d, { officeId: ID, guidelineId: ID }),
  ],
  [
    "POST /api/offices/:id/groups",
    "POST",
    `/api/offices/${ID}/groups`,
    (d, r) => handlers.createAgentGroup(r, d, { officeId: ID }),
  ],
  [
    "PATCH /api/groups/:id",
    "PATCH",
    `/api/groups/${ID}`,
    (d, r) => handlers.updateAgentGroup(r, d, { groupId: ID }),
  ],
  [
    "POST /api/agents/:id/duplicate",
    "POST",
    `/api/agents/${ID}/duplicate`,
    (d, r) => handlers.duplicateAgent(r, d, { agentId: ID }),
  ],
  [
    "POST /api/agents/:id/restriction",
    "POST",
    `/api/agents/${ID}/restriction`,
    (d, r) => handlers.restrictAgent(r, d, { agentId: ID }),
  ],
  [
    "PUT /api/agents/:id/permissions",
    "PUT",
    `/api/agents/${ID}/permissions`,
    (d, r) => handlers.setAgentPermissions(r, d, { agentId: ID }),
  ],
  [
    "POST /api/agents/:id/permissions/always-allow",
    "POST",
    `/api/agents/${ID}/permissions/always-allow`,
    (d, r) => handlers.alwaysAllowTool(r, d, { agentId: ID }),
  ],
  [
    "PUT /api/agents/:id/tools",
    "PUT",
    `/api/agents/${ID}/tools`,
    (d, r) => handlers.setAgentToolAccess(r, d, { agentId: ID }),
  ],
  ["POST /api/tasks", "POST", "/api/tasks", (d, r) => handlers.createTask(r, d)],
  [
    "PATCH /api/tasks/:id",
    "PATCH",
    `/api/tasks/${ID}`,
    (d, r) => handlers.updateTask(r, d, { taskId: ID }),
  ],
  [
    "POST /api/tasks/:id/transitions",
    "POST",
    `/api/tasks/${ID}/transitions`,
    (d, r) => handlers.transitionTask(r, d, { taskId: ID }),
  ],
  [
    "POST /api/tasks/:id/answer",
    "POST",
    `/api/tasks/${ID}/answer`,
    (d, r) => handlers.answerTaskQuestion(r, d, { taskId: ID }),
  ],
  [
    "POST /api/tasks/:id/ceo-assignment",
    "POST",
    `/api/tasks/${ID}/ceo-assignment`,
    (d, r) => handlers.assignTaskFromCeo(r, d, { taskId: ID }),
  ],
  [
    "POST /api/tasks/from-agent",
    "POST",
    "/api/tasks/from-agent",
    (d, r) => handlers.performAgentAction(r, d),
  ],
  [
    "POST /api/tasks/dispatch",
    "POST",
    "/api/tasks/dispatch",
    (d, r) => handlers.dispatchTasks(r, d),
  ],
  [
    "POST /api/tasks/reconcile",
    "POST",
    "/api/tasks/reconcile",
    (d, r) => handlers.reconcileTasks(r, d),
  ],
  [
    "POST /api/bridge-events",
    "POST",
    "/api/bridge-events",
    (d, r) => handlers.relayBridgeEvent(r, d),
  ],
  ["POST /api/routines", "POST", "/api/routines", (d, r) => handlers.createRoutine(r, d)],
  [
    "PATCH /api/routines/:id",
    "PATCH",
    `/api/routines/${ID}`,
    (d, r) => handlers.updateRoutine(r, d, { routineId: ID }),
  ],
  [
    "POST /api/routines/:id/run",
    "POST",
    `/api/routines/${ID}/run`,
    (d, r) => handlers.runRoutine(r, d, { routineId: ID }),
  ],
  [
    "POST /api/conversation/new",
    "POST",
    "/api/conversation/new",
    (d, r) => handlers.startNewConversation(r, d),
  ],
  [
    "POST /api/conversation/read",
    "POST",
    "/api/conversation/read",
    (d, r) => handlers.markConversationRead(r, d),
  ],
  [
    "POST /api/agents/:id/conversation/messages",
    "POST",
    `/api/agents/${ID}/conversation/messages`,
    (d, r) => handlers.sendAgentChatMessage(r, d, { agentId: ID }),
  ],
  [
    "POST /api/agents/:id/conversation/replies",
    "POST",
    `/api/agents/${ID}/conversation/replies`,
    (d, r) => handlers.recordAgentChatReply(r, d, { agentId: ID }),
  ],
  [
    "POST /api/agents/:id/conversation/new",
    "POST",
    `/api/agents/${ID}/conversation/new`,
    (d, r) => handlers.startAgentConversation(r, d, { agentId: ID }),
  ],
  [
    "POST /api/conversation/messages",
    "POST",
    "/api/conversation/messages",
    (d, r) => handlers.sendConversationMessage(r, d),
  ],
  [
    "POST /api/conversation/ceo-replies",
    "POST",
    "/api/conversation/ceo-replies",
    (d, r) => handlers.recordCeoReply(r, d),
  ],
  [
    "POST /api/conversation/messages/:id/accept",
    "POST",
    `/api/conversation/messages/${ID}/accept`,
    (d, r) => handlers.acceptTaskProposal(r, d, { messageId: ID }),
  ],
  [
    "POST /api/conversation/messages/:id/decline",
    "POST",
    `/api/conversation/messages/${ID}/decline`,
    (d, r) => handlers.declineTaskProposal(r, d, { messageId: ID }),
  ],
  ["POST /api/workflows", "POST", "/api/workflows", (d, r) => handlers.createWorkflow(r, d)],
  [
    "PATCH /api/workflows/:id",
    "PATCH",
    `/api/workflows/${ID}`,
    (d, r) => handlers.updateWorkflow(r, d, { workflowId: ID }),
  ],
  [
    "POST /api/workflows/:id/duplicate",
    "POST",
    `/api/workflows/${ID}/duplicate`,
    (d, r) => handlers.duplicateWorkflow(r, d, { workflowId: ID }),
  ],
  ["PATCH /api/company", "PATCH", "/api/company", (d, r) => handlers.updateCompany(r, d)],
  [
    "POST /api/company/template",
    "POST",
    "/api/company/template",
    (d, r) => handlers.applyCompanyTemplate(r, d),
  ],
];

function request(
  method: string,
  path: string,
  body: BodyInit | null,
  headers: Record<string, string> = { "content-type": "application/json" },
) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: { host: "localhost:3000", ...headers },
    body,
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

describe("plafond du corps", () => {
  it("est de 64 Kio", () => {
    expect(MAX_REQUEST_BODY_BYTES).toBe(64 * 1024);
  });
});

/**
 * Plafond de la route (Kio) : 64 Kio, sauf la demande d'un agent (#213), qui porte l'entrée de 64 Kio
 * d'un brouillon de workflow plus son enveloppe (68 Kio).
 */
const limitKib = (path: string) => (path === "/api/tasks/from-agent" ? 68 : 64);

describe.each(WRITE_ROUTES)("%s", (_route, method, path, run) => {
  it("refuse un corps trop gros : 413, message à jour", async () => {
    const world = createHttpWorld();
    const big = JSON.stringify({ name: "x".repeat(MAX_REQUEST_BODY_BYTES * 2) });
    const response = await run(world.deps, request(method, path, big));
    expect(response.status).toBe(413);
    expect((await json(response)).error).toEqual({
      code: "payload_too_large",
      message: `Le corps de la requête dépasse ${limitKib(path)} Kio.`,
    });
  });

  it("refuse un corps trop gros même sans Content-Length déclaré (lecture en flux)", async () => {
    const world = createHttpWorld();
    const chunk = new TextEncoder().encode(`{"a":"${"x".repeat(1024)}`);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent > MAX_REQUEST_BODY_BYTES * 2) return controller.close();
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const response = await run(
      world.deps,
      new Request(`http://localhost:3000${path}`, {
        method,
        headers: { host: "localhost:3000", "content-type": "application/json" },
        body: stream,
        // @ts-expect-error `duplex` est requis par Node pour un corps en flux.
        duplex: "half",
      }),
    );
    expect(response.status).toBe(413);
  });

  it("refuse un JSON invalide : 400", async () => {
    const world = createHttpWorld();
    const response = await run(world.deps, request(method, path, "{pas du json"));
    expect(response.status).toBe(400);
    expect((await json(response)).error.code).toBe("bad_request");
  });

  it("refuse une clé inconnue ou un corps qui n'est pas un objet : 400 sans écho de la valeur", async () => {
    const world = createHttpWorld();
    for (const body of [{ inconnue: "valeur-secrète" }, [1], "texte", null]) {
      const response = await run(world.deps, request(method, path, JSON.stringify(body)));
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(JSON.stringify(await json(response))).not.toContain("valeur-secrète");
    }
  });

  it("refuse un autre type de contenu : 415 (impose un preflight aux origines tierces)", async () => {
    const world = createHttpWorld();
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data"]) {
      const response = await run(world.deps, request(method, path, "{}", { "content-type": type }));
      expect(response.status, type).toBe(415);
    }
    const missing = await run(world.deps, request(method, path, "{}", {}));
    expect(missing.status).toBe(415);
  });

  it("n'écrit rien quand la requête est refusée", async () => {
    const world = createHttpWorld();
    await run(world.deps, request(method, path, JSON.stringify({ inconnue: 1 })));
    const state = world.uowFor("user-test").snapshot();
    expect(
      [state.offices, state.agents, state.tasks, state.activity, state.workflows].map(
        (l) => l.length,
      ),
    ).toEqual([0, 0, 0, 0, 0]);
  });
});
