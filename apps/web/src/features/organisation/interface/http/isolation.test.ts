import { describe, expect, it } from "vitest";
import type { Id } from "@open-space/shared/domain";
import { createHttpWorld } from "./testing/http-world";
import { ISOLATION_MATRIX } from "./testing/isolation-matrix";
import type { IdGenerator } from "../../application/ports";
import * as handlers from "./handlers";

// Isolation des entreprises (#76), route par route : l'utilisateur B ne lit, ne modifie ni ne
// supprime rien de ce qui appartient à A, même en connaissant les identifiants (404, jamais 403),
// et sans session toute route répond 401. Un test couvre CHAQUE handler exporté.

class UuidSequence implements IdGenerator {
  private counter = 0;
  newId(): Id {
    this.counter += 1;
    return `00000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`;
  }
}

const UNKNOWN = "20000000-0000-4000-8000-000000000000";
const ATTEMPT = "30000000-0000-4000-8000-000000000001";

function call(path: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost:3000${path}`, {
    method,
    headers: {
      host: "localhost:3000",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const json = async (response: Response) => (await response.json()) as Record<string, any>;

/** A possède un bureau, un agent, une tâche à faire affectée et un profil personnalisé. */
async function setup(workingDirectory = "siege-a") {
  const world = createHttpWorld({ ids: new UuidSequence() });
  const { deps } = world;
  // Entreprises des deux comptes enregistrées d'avance : les assertions les retrouvent par compte.
  world.companyIdOf("user-a");
  world.companyIdOf("user-b");
  world.currentUser.signIn("user-a");
  const office = (
    await json(
      await handlers.createOffice(
        call("/api/offices", "POST", { name: "Siège A", workingDirectory, seats: 3 }),
        deps,
      ),
    )
  ).office.id as Id;
  const agent = (
    await json(
      await handlers.createAgent(
        call("/api/agents", "POST", {
          name: "Ada",
          role: "Dev",
          systemPrompt: "",
          capabilities: ["read"],
          model: "",
          appearance: { color: "#112233" },
          officeId: office,
        }),
        deps,
      ),
    )
  ).agent.id as Id;
  const task = (
    await json(
      await handlers.createTask(
        call("/api/tasks", "POST", {
          title: "Tâche A",
          description: "d",
          officeId: office,
          agentId: agent,
        }),
        deps,
      ),
    )
  ).task.id as Id;
  await handlers.createCustomProfile(
    call("/api/catalogue", "POST", {
      name: "Léa",
      jobTitle: "Relectrice",
      instructions: "Tu relis.",
      capabilities: ["read"],
      model: "haiku",
      color: "#3b82f6",
    }),
    deps,
  );
  const workflow = (
    await json(
      await handlers.createWorkflow(
        call("/api/workflows", "POST", {
          name: "Workflow A",
          description: "",
          startStepId: "a",
          maxLoops: 3,
          steps: [
            {
              id: "a",
              type: "work",
              title: "Écrire",
              instructions: "Écris.",
              agentId: agent,
              next: { kind: "end" },
            },
          ],
        }),
        deps,
      ),
    )
  ).workflow.id as Id;
  const activity = (await json(await handlers.listActivity(call("/api/activity"), deps))).entries;
  world.currentUser.signIn("user-b");
  return {
    world,
    deps,
    office,
    agent,
    task,
    workflow,
    activityIds: activity.map((e: { id: Id }) => e.id) as Id[],
  };
}

describe("sans session : chaque route répond 401 et n'écrit rien", () => {
  const request = (path: string, method: string, body?: unknown) => call(path, method, body);
  const routes: [
    string,
    (deps: Parameters<typeof handlers.listOffices>[1]) => Promise<Response>,
  ][] = [
    ["GET /api/offices", (d) => handlers.listOffices(request("/api/offices", "GET"), d)],
    [
      "GET /api/offices/free-slots",
      (d) => handlers.listFreeSlots(request("/api/offices/free-slots", "GET"), d),
    ],
    ["GET /api/break-room", (d) => handlers.getBreakRoom(request("/api/break-room", "GET"), d)],
    [
      "POST /api/break-room",
      (d) => handlers.addBreakRoom(request("/api/break-room", "POST", { slot: { x: 1, y: 0 } }), d),
    ],
    [
      "DELETE /api/break-room",
      (d) => handlers.removeBreakRoom(request("/api/break-room", "DELETE"), d),
    ],
    [
      "POST /api/offices",
      (d) =>
        handlers.createOffice(
          request("/api/offices", "POST", { name: "X", workingDirectory: "x", seats: 3 }),
          d,
        ),
    ],
    [
      "GET /api/offices/:id",
      (d) =>
        handlers.getOffice(request(`/api/offices/${UNKNOWN}`, "GET"), d, { officeId: UNKNOWN }),
    ],
    [
      "PATCH /api/offices/:id",
      (d) =>
        handlers.updateOffice(request(`/api/offices/${UNKNOWN}`, "PATCH", { name: "X" }), d, {
          officeId: UNKNOWN,
        }),
    ],
    [
      "DELETE /api/offices/:id",
      (d) =>
        handlers.deleteOffice(request(`/api/offices/${UNKNOWN}`, "DELETE"), d, {
          officeId: UNKNOWN,
        }),
    ],
    ["GET /api/catalogue", (d) => handlers.listCatalogue(request("/api/catalogue", "GET"), d)],
    [
      "POST /api/catalogue",
      (d) => handlers.createCustomProfile(request("/api/catalogue", "POST", {}), d),
    ],
    ["GET /api/agents", (d) => handlers.listAgents(request("/api/agents", "GET"), d)],
    ["POST /api/agents", (d) => handlers.createAgent(request("/api/agents", "POST", {}), d)],
    [
      "GET /api/agents/:id",
      (d) => handlers.getAgent(request(`/api/agents/${UNKNOWN}`, "GET"), d, { agentId: UNKNOWN }),
    ],
    [
      "PATCH /api/agents/:id",
      (d) =>
        handlers.updateAgent(request(`/api/agents/${UNKNOWN}`, "PATCH", { name: "X" }), d, {
          agentId: UNKNOWN,
        }),
    ],
    [
      "DELETE /api/agents/:id",
      (d) =>
        handlers.deleteAgent(request(`/api/agents/${UNKNOWN}`, "DELETE"), d, { agentId: UNKNOWN }),
    ],
    ["GET /api/tasks", (d) => handlers.listTasks(request("/api/tasks", "GET"), d)],
    ["POST /api/tasks", (d) => handlers.createTask(request("/api/tasks", "POST", {}), d)],
    [
      "GET /api/tasks/:id",
      (d) => handlers.getTask(request(`/api/tasks/${UNKNOWN}`, "GET"), d, { taskId: UNKNOWN }),
    ],
    [
      "PATCH /api/tasks/:id",
      (d) =>
        handlers.updateTask(request(`/api/tasks/${UNKNOWN}`, "PATCH", { title: "X" }), d, {
          taskId: UNKNOWN,
        }),
    ],
    [
      "DELETE /api/tasks/:id",
      (d) =>
        handlers.deleteTask(request(`/api/tasks/${UNKNOWN}`, "DELETE"), d, { taskId: UNKNOWN }),
    ],
    [
      "POST /api/tasks/:id/transitions",
      (d) =>
        handlers.transitionTask(
          request(`/api/tasks/${UNKNOWN}/transitions`, "POST", { action: "approve" }),
          d,
          { taskId: UNKNOWN },
        ),
    ],
    [
      "GET /api/tasks/pending-questions",
      (d) => handlers.listPendingQuestions(request("/api/tasks/pending-questions", "GET"), d),
    ],
    [
      "POST /api/tasks/:id/answer",
      (d) =>
        handlers.answerTaskQuestion(
          request(`/api/tasks/${UNKNOWN}/answer`, "POST", { attemptId: UNKNOWN, answer: "x" }),
          d,
          { taskId: UNKNOWN },
        ),
    ],
    [
      "POST /api/tasks/:id/resume",
      (d) =>
        handlers.resumePausedTask(
          request(`/api/tasks/${UNKNOWN}/resume`, "POST", { capacity: 1 }),
          d,
          { taskId: UNKNOWN },
        ),
    ],
    [
      "POST /api/tasks/:id/ceo-assignment",
      (d) =>
        handlers.assignTaskFromCeo(
          request(`/api/tasks/${UNKNOWN}/ceo-assignment`, "POST", {
            agentId: UNKNOWN,
            reason: "x",
          }),
          d,
          { taskId: UNKNOWN },
        ),
    ],
    [
      "POST /api/tasks/:id/workflow",
      (d) =>
        handlers.startWorkflowRun(
          request(`/api/tasks/${UNKNOWN}/workflow`, "POST", {
            workflowId: "dev-reviewed",
            assignments: {},
          }),
          d,
          { taskId: UNKNOWN },
        ),
    ],
    [
      "GET /api/tasks/:id/workflow",
      (d) =>
        handlers.getWorkflowRun(request(`/api/tasks/${UNKNOWN}/workflow`, "GET"), d, {
          taskId: UNKNOWN,
        }),
    ],
    [
      "POST /api/tasks/:id/workflow/retry",
      (d) =>
        handlers.retryWorkflowRun(request(`/api/tasks/${UNKNOWN}/workflow/retry`, "POST", {}), d, {
          taskId: UNKNOWN,
        }),
    ],
    [
      "POST /api/tasks/:id/workflow/stop",
      (d) =>
        handlers.stopWorkflowRun(request(`/api/tasks/${UNKNOWN}/workflow/stop`, "POST", {}), d, {
          taskId: UNKNOWN,
        }),
    ],
    ["GET /api/ceo/team", (d) => handlers.getCeoTeam(request("/api/ceo/team", "GET"), d)],
    [
      "POST /api/tasks/from-agent",
      (d) =>
        handlers.performAgentAction(
          request("/api/tasks/from-agent", "POST", {
            requestId: "req-1",
            taskId: UNKNOWN,
            attemptId: ATTEMPT,
            agentId: UNKNOWN,
            action: { kind: "create_task", title: "X" },
          }),
          d,
        ),
    ],
    [
      "POST /api/tasks/dispatch",
      (d) => handlers.dispatchTasks(request("/api/tasks/dispatch", "POST", { capacity: 1 }), d),
    ],
    [
      "POST /api/tasks/reconcile",
      (d) => handlers.reconcileTasks(request("/api/tasks/reconcile", "POST", { alive: [] }), d),
    ],
    ["GET /api/activity", (d) => handlers.listActivity(request("/api/activity", "GET"), d)],
    [
      "GET /api/deliverables",
      (d) => handlers.listDeliverables(request("/api/deliverables", "GET"), d),
    ],
    [
      "POST /api/bridge-events",
      (d) =>
        handlers.relayBridgeEvent(
          request("/api/bridge-events", "POST", { type: "task.started" }),
          d,
        ),
    ],
    [
      "GET /api/company-templates",
      (d) => handlers.listCompanyTemplates(request("/api/company-templates", "GET"), d),
    ],
    [
      "POST /api/company/template",
      (d) =>
        handlers.applyCompanyTemplate(
          request("/api/company/template", "POST", { templateId: "content", projects: {} }),
          d,
        ),
    ],
    ["GET /api/routines", (d) => handlers.listRoutines(request("/api/routines", "GET"), d)],
    ["POST /api/routines", (d) => handlers.createRoutine(request("/api/routines", "POST", {}), d)],
    [
      "GET /api/routines/:id",
      (d) =>
        handlers.getRoutine(request(`/api/routines/${UNKNOWN}`, "GET"), d, {
          routineId: UNKNOWN,
        }),
    ],
    [
      "PATCH /api/routines/:id",
      (d) =>
        handlers.updateRoutine(
          request(`/api/routines/${UNKNOWN}`, "PATCH", { status: "paused" }),
          d,
          {
            routineId: UNKNOWN,
          },
        ),
    ],
    [
      "DELETE /api/routines/:id",
      (d) =>
        handlers.deleteRoutine(request(`/api/routines/${UNKNOWN}`, "DELETE"), d, {
          routineId: UNKNOWN,
        }),
    ],
    [
      "POST /api/routines/:id/run",
      (d) =>
        handlers.runRoutine(request(`/api/routines/${UNKNOWN}/run`, "POST", {}), d, {
          routineId: UNKNOWN,
        }),
    ],
    [
      "GET /api/routines/:id/history",
      (d) =>
        handlers.getRoutineHistory(request(`/api/routines/${UNKNOWN}/history`, "GET"), d, {
          routineId: UNKNOWN,
        }),
    ],
    ["GET /api/workflows", (d) => handlers.listWorkflows(request("/api/workflows", "GET"), d)],
    [
      "POST /api/workflows",
      (d) => handlers.createWorkflow(request("/api/workflows", "POST", {}), d),
    ],
    [
      "GET /api/workflows/:id",
      (d) =>
        handlers.getWorkflow(request(`/api/workflows/${UNKNOWN}`, "GET"), d, {
          workflowId: UNKNOWN,
        }),
    ],
    [
      "PATCH /api/workflows/:id",
      (d) =>
        handlers.updateWorkflow(request(`/api/workflows/${UNKNOWN}`, "PATCH", { name: "X" }), d, {
          workflowId: UNKNOWN,
        }),
    ],
    [
      "DELETE /api/workflows/:id",
      (d) =>
        handlers.deleteWorkflow(request(`/api/workflows/${UNKNOWN}`, "DELETE"), d, {
          workflowId: UNKNOWN,
        }),
    ],
    [
      "POST /api/workflows/:id/duplicate",
      (d) =>
        handlers.duplicateWorkflow(request(`/api/workflows/${UNKNOWN}/duplicate`, "POST", {}), d, {
          workflowId: UNKNOWN,
        }),
    ],
    [
      "GET /api/company/tools",
      (d) => handlers.listCompanyTools(request("/api/company/tools", "GET"), d),
    ],
    [
      "POST /api/company/tools",
      (d) =>
        handlers.addCompanyTool(
          request("/api/company/tools", "POST", { kind: "browser", name: "Navigateur" }),
          d,
        ),
    ],
    [
      "DELETE /api/company/tools/:id",
      (d) =>
        handlers.removeCompanyTool(request("/api/company/tools/docs", "DELETE"), d, {
          toolId: "docs",
        }),
    ],
    [
      "PUT /api/offices/:id/tools",
      (d) =>
        handlers.setOfficeToolAccess(
          request(`/api/offices/${UNKNOWN}/tools`, "PUT", { mode: "inherit" }),
          d,
          { officeId: UNKNOWN },
        ),
    ],
    [
      "POST /api/offices/:id/guidelines",
      (d) =>
        handlers.addOfficeGuideline(
          request(`/api/offices/${UNKNOWN}/guidelines`, "POST", { text: "X" }),
          d,
          { officeId: UNKNOWN },
        ),
    ],
    [
      "PATCH /api/offices/:id/guidelines/:id",
      (d) =>
        handlers.reviseOfficeGuideline(
          request(`/api/offices/${UNKNOWN}/guidelines/${UNKNOWN}`, "PATCH", { text: "X" }),
          d,
          { officeId: UNKNOWN, guidelineId: UNKNOWN },
        ),
    ],
    [
      "DELETE /api/offices/:id/guidelines/:id",
      (d) =>
        handlers.removeOfficeGuideline(
          request(`/api/offices/${UNKNOWN}/guidelines/${UNKNOWN}`, "DELETE"),
          d,
          { officeId: UNKNOWN, guidelineId: UNKNOWN },
        ),
    ],
    ["GET /api/groups", (d) => handlers.listAllAgentGroups(request("/api/groups", "GET"), d)],
    [
      "GET /api/offices/:id/groups",
      (d) =>
        handlers.listAgentGroups(request(`/api/offices/${UNKNOWN}/groups`, "GET"), d, {
          officeId: UNKNOWN,
        }),
    ],
    [
      "POST /api/offices/:id/groups",
      (d) =>
        handlers.createAgentGroup(
          request(`/api/offices/${UNKNOWN}/groups`, "POST", { name: "X", memberIds: [] }),
          d,
          { officeId: UNKNOWN },
        ),
    ],
    [
      "PATCH /api/groups/:id",
      (d) =>
        handlers.updateAgentGroup(request(`/api/groups/${UNKNOWN}`, "PATCH", { name: "X" }), d, {
          groupId: UNKNOWN,
        }),
    ],
    [
      "DELETE /api/groups/:id",
      (d) =>
        handlers.deleteAgentGroup(request(`/api/groups/${UNKNOWN}`, "DELETE"), d, {
          groupId: UNKNOWN,
        }),
    ],
    [
      "POST /api/agents/:id/duplicate",
      (d) =>
        handlers.duplicateAgent(
          request(`/api/agents/${UNKNOWN}/duplicate`, "POST", {
            officeId: UNKNOWN,
            name: "Alice",
            color: "#3b82f6",
          }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "POST /api/agents/:id/restriction",
      (d) =>
        handlers.restrictAgent(
          request(`/api/agents/${UNKNOWN}/restriction`, "POST", { capabilities: ["read"] }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "PUT /api/agents/:id/permissions",
      (d) =>
        handlers.setAgentPermissions(
          request(`/api/agents/${UNKNOWN}/permissions`, "PUT", {
            levels: { read: "auto", edit: "ask", web: "never", commands: "never" },
          }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "POST /api/agents/:id/permissions/always-allow",
      (d) =>
        handlers.alwaysAllowTool(
          request(`/api/agents/${UNKNOWN}/permissions/always-allow`, "POST", { tool: "Bash" }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "PUT /api/agents/:id/tools",
      (d) =>
        handlers.setAgentToolAccess(
          request(`/api/agents/${UNKNOWN}/tools`, "PUT", { mode: "inherit" }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "GET /api/agents/:id/tools/effective",
      (d) =>
        handlers.getEffectiveTools(request(`/api/agents/${UNKNOWN}/tools/effective`, "GET"), d, {
          agentId: UNKNOWN,
        }),
    ],
    [
      "GET /api/connector-registry",
      (d) =>
        handlers.searchConnectorRegistry(request("/api/connector-registry?q=notion", "GET"), d),
    ],
    [
      "GET /api/agents/:id/conversation",
      (d) =>
        handlers.getAgentConversation(request(`/api/agents/${UNKNOWN}/conversation`, "GET"), d, {
          agentId: UNKNOWN,
        }),
    ],
    [
      "GET /api/agents/:id/conversation/context",
      (d) =>
        handlers.getAgentChatContext(
          request(`/api/agents/${UNKNOWN}/conversation/context`, "GET"),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "POST /api/agents/:id/conversation/messages",
      (d) =>
        handlers.sendAgentChatMessage(
          request(`/api/agents/${UNKNOWN}/conversation/messages`, "POST", { content: "x" }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "POST /api/agents/:id/conversation/replies",
      (d) =>
        handlers.recordAgentChatReply(
          request(`/api/agents/${UNKNOWN}/conversation/replies`, "POST", {
            conversationId: UNKNOWN,
            requestId: "r1",
            content: "x",
          }),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "POST /api/agents/:id/conversation/new",
      (d) =>
        handlers.startAgentConversation(
          request(`/api/agents/${UNKNOWN}/conversation/new`, "POST", {}),
          d,
          { agentId: UNKNOWN },
        ),
    ],
    [
      "GET /api/agents/:id/conversations",
      (d) =>
        handlers.listAgentConversations(request(`/api/agents/${UNKNOWN}/conversations`, "GET"), d, {
          agentId: UNKNOWN,
        }),
    ],
    [
      "GET /api/agents/:id/conversations/:id",
      (d) =>
        handlers.getPastAgentConversation(
          request(`/api/agents/${UNKNOWN}/conversations/${UNKNOWN}`, "GET"),
          d,
          { agentId: UNKNOWN, conversationId: UNKNOWN },
        ),
    ],
    [
      "DELETE /api/agents/:id/conversations/:id",
      (d) =>
        handlers.deleteAgentConversation(
          request(`/api/agents/${UNKNOWN}/conversations/${UNKNOWN}`, "DELETE"),
          d,
          { agentId: UNKNOWN, conversationId: UNKNOWN },
        ),
    ],
    [
      "GET /api/conversation",
      (d) => handlers.getConversation(request("/api/conversation", "GET"), d),
    ],
    [
      "GET /api/conversation/context",
      (d) => handlers.getConversationContext(request("/api/conversation/context", "GET"), d),
    ],
    [
      "POST /api/conversation/new",
      (d) => handlers.startNewConversation(request("/api/conversation/new", "POST", {}), d),
    ],
    [
      "POST /api/conversation/read",
      (d) => handlers.markConversationRead(request("/api/conversation/read", "POST", {}), d),
    ],
    [
      "POST /api/conversation/messages",
      (d) =>
        handlers.sendConversationMessage(
          request("/api/conversation/messages", "POST", { content: "Salut" }),
          d,
        ),
    ],
    [
      "POST /api/conversation/ceo-replies",
      (d) =>
        handlers.recordCeoReply(
          request("/api/conversation/ceo-replies", "POST", {
            conversationId: UNKNOWN,
            requestId: "req-1",
            content: "Bonjour",
          }),
          d,
        ),
    ],
    [
      "POST /api/conversation/messages/:id/accept",
      (d) =>
        handlers.acceptTaskProposal(
          request(`/api/conversation/messages/${UNKNOWN}/accept`, "POST", {}),
          d,
          { messageId: UNKNOWN },
        ),
    ],
    [
      "POST /api/conversation/messages/:id/decline",
      (d) =>
        handlers.declineTaskProposal(
          request(`/api/conversation/messages/${UNKNOWN}/decline`, "POST", {}),
          d,
          { messageId: UNKNOWN },
        ),
    ],
    ["GET /api/company", (d) => handlers.getCompany(request("/api/company", "GET"), d)],
    [
      "PATCH /api/company",
      (d) => handlers.updateCompany(request("/api/company", "PATCH", { name: "X" }), d),
    ],
  ];

  it.each(routes)("%s", async (_name, run) => {
    const world = createHttpWorld({ ids: new UuidSequence() });
    world.currentUser.signOut();
    const response = await run(world.deps);
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await json(response)).error).toMatchObject({ code: "unauthenticated" });
    expect(world.companies.snapshot()).toEqual([]);
  });

  it("la matrice partagée avec le garde-fou des routes décrit exactement ces tests", () => {
    expect(routes.map(([name]) => name).sort()).toEqual(
      ISOLATION_MATRIX.map((entry) => entry.route).sort(),
    );
  });

  it("couvre tous les handlers exportés (un nouveau handler sans test d'isolation fait échouer)", () => {
    const covered = routes.length;
    const exported = Object.entries(handlers).filter(
      ([name, value]) => typeof value === "function" && name !== "handle",
    );
    expect(exported.length).toBe(covered);
  });
});

describe("B face aux données de A : jamais de lecture, de modification ni de suppression", () => {
  it("bureaux : liste vide, 404 en lecture, modification et suppression, étage vierge", async () => {
    const { deps, office } = await setup();
    expect((await json(await handlers.listOffices(call("/api/offices"), deps))).offices).toEqual(
      [],
    );
    const path = `/api/offices/${office}`;
    for (const response of [
      await handlers.getOffice(call(path), deps, { officeId: office }),
      await handlers.updateOffice(call(path, "PATCH", { name: "Piraté" }), deps, {
        officeId: office,
      }),
      await handlers.deleteOffice(call(path, "DELETE"), deps, { officeId: office }),
    ]) {
      expect(response.status).toBe(404);
      expect((await json(response)).error.code).toBe("not_found");
    }
    // Étage de B vierge : l'origine est libre, même si A l'occupe.
    expect(
      (await json(await handlers.listFreeSlots(call("/api/offices/free-slots"), deps))).slots,
    ).toEqual([{ x: 0, y: 0 }]);
    const own = await handlers.createOffice(
      call("/api/offices", "POST", { name: "Siège B", workingDirectory: "siege-b", seats: 3 }),
      deps,
    );
    expect(own.status).toBe(201);
    expect((await json(own)).office.slot).toEqual({ x: 0, y: 0 });
  });

  it("salle de pause : celle de A est invisible pour B, qui ne peut pas la supprimer", async () => {
    const { world, deps } = await setup();
    const path = "/api/break-room";
    const read = async () => (await json(await handlers.getBreakRoom(call(path), deps))).breakRoom;
    world.currentUser.signIn("user-a");
    await handlers.addBreakRoom(call(path, "POST", { slot: { x: 1, y: 0 } }), deps);
    world.currentUser.signIn("user-b");
    expect(await read()).toBeNull();
    expect((await handlers.removeBreakRoom(call(path, "DELETE"), deps)).status).toBe(204);
    world.currentUser.signIn("user-a");
    expect((await read()).slot).toEqual({ x: 1, y: 0 });
  });

  it("agents : liste vide, 404 en lecture, modification, suppression ; recruter dans le bureau de A : 422", async () => {
    const { deps, office, agent } = await setup();
    expect((await json(await handlers.listAgents(call("/api/agents"), deps))).agents).toEqual([]);
    expect(
      (await json(await handlers.listAgents(call(`/api/agents?officeId=${office}`), deps))).agents,
    ).toEqual([]);
    const path = `/api/agents/${agent}`;
    for (const response of [
      await handlers.getAgent(call(path), deps, { agentId: agent }),
      await handlers.updateAgent(call(path, "PATCH", { name: "Piraté" }), deps, { agentId: agent }),
      await handlers.updateAgent(call(path, "PATCH", { officeId: null }), deps, { agentId: agent }),
      await handlers.updateAgent(call(path, "PATCH", { model: "opus" }), deps, { agentId: agent }),
      await handlers.deleteAgent(call(path, "DELETE"), deps, { agentId: agent }),
      await handlers.setAgentPermissions(
        call(`${path}/permissions`, "PUT", {
          levels: { read: "auto", edit: "auto", web: "never", commands: "auto" },
        }),
        deps,
        { agentId: agent },
      ),
      await handlers.setAgentPermissions(
        call(`${path}/permissions`, "PUT", { skillLevels: { docs: "auto" } }),
        deps,
        { agentId: agent },
      ),
      await handlers.alwaysAllowTool(
        call(`${path}/permissions/always-allow`, "POST", { tool: "Bash" }),
        deps,
        { agentId: agent },
      ),
    ]) {
      expect(response.status).toBe(404);
    }
    const hire = await handlers.createAgent(
      call("/api/agents", "POST", {
        name: "Intrus",
        role: "Dev",
        systemPrompt: "",
        capabilities: ["read"],
        model: "",
        appearance: { color: "#112233" },
        officeId: office,
      }),
      deps,
    );
    expect(hire.status).toBe(422);
    expect((await json(hire)).error.code).toBe("unknown_reference");
  });

  it("tâches : liste vide, 404 en lecture, modification, suppression, transition ; créer dans le bureau de A : 422", async () => {
    const { deps, office, agent, task } = await setup();
    expect((await json(await handlers.listTasks(call("/api/tasks"), deps))).tasks).toEqual([]);
    expect(
      (await json(await handlers.listTasks(call(`/api/tasks?officeId=${office}`), deps))).tasks,
    ).toEqual([]);
    const path = `/api/tasks/${task}`;
    for (const response of [
      await handlers.getTask(call(path), deps, { taskId: task }),
      await handlers.updateTask(call(path, "PATCH", { title: "Piratée" }), deps, { taskId: task }),
      await handlers.updateTask(call(path, "PATCH", { agentId: null }), deps, { taskId: task }),
      await handlers.deleteTask(call(path, "DELETE"), deps, { taskId: task }),
      await handlers.transitionTask(
        call(`${path}/transitions`, "POST", { action: "retry" }),
        deps,
        { taskId: task },
      ),
      await handlers.resumePausedTask(call(`${path}/resume`, "POST", { capacity: 1 }), deps, {
        taskId: task,
      }),
      await handlers.answerTaskQuestion(
        call(`${path}/answer`, "POST", { attemptId: task, answer: "x" }),
        deps,
        { taskId: task },
      ),
    ]) {
      expect(response.status).toBe(404);
    }
    for (const body of [
      { title: "Intruse", description: "", officeId: office },
      { title: "Intruse", description: "", officeId: office, agentId: agent },
    ]) {
      const created = await handlers.createTask(call("/api/tasks", "POST", body), deps);
      expect(created.status).toBe(422);
      expect((await json(created)).error.code).toBe("unknown_reference");
    }
  });

  it("workflow d'une tâche : B ne lance, ne lit, ne relance ni n'arrête celui de A (404) ; A le garde", async () => {
    const { world, deps, task, workflow } = await setup();
    world.currentUser.signIn("user-a");
    const started = await handlers.startWorkflowRun(
      call(`/api/tasks/${task}/workflow`, "POST", {
        workflowId: workflow,
      }),
      deps,
      { taskId: task },
    );
    expect(started.status).toBe(201);
    world.currentUser.signIn("user-b");
    const path = `/api/tasks/${task}/workflow`;
    const params = { taskId: task };
    for (const response of [
      await handlers.getWorkflowRun(call(path), deps, params),
      await handlers.startWorkflowRun(
        call(path, "POST", { workflowId: "dev-reviewed" }),
        deps,
        params,
      ),
      await handlers.retryWorkflowRun(call(`${path}/retry`, "POST", {}), deps, params),
      await handlers.stopWorkflowRun(call(`${path}/stop`, "POST", {}), deps, params),
    ]) {
      expect(response.status).toBe(404);
    }
    world.currentUser.signIn("user-a");
    const run = (await json(await handlers.getWorkflowRun(call(path), deps, params))).run;
    expect(run).toMatchObject({ status: "running", workflowId: workflow });
  });

  it("CEO : B ne confie pas la tâche de A (404) et voit l'équipe de sa propre entreprise (vide)", async () => {
    const { deps, task, agent } = await setup();
    const response = await handlers.assignTaskFromCeo(
      call(`/api/tasks/${task}/ceo-assignment`, "POST", { agentId: agent, reason: "Piraté" }),
      deps,
      { taskId: task },
    );
    expect(response.status).toBe(404);
    const team = await handlers.getCeoTeam(call("/api/ceo/team"), deps);
    expect((await json(team)).team).toEqual([]);
  });

  it("répartition et réconciliation : B ne réserve ni ne perd jamais les tâches de A", async () => {
    const { world, deps, task } = await setup();
    const dispatched = await handlers.dispatchTasks(
      call("/api/tasks/dispatch", "POST", { capacity: 10 }),
      deps,
    );
    expect(dispatched.status).toBe(200);
    expect((await json(dispatched)).assignments).toEqual([]);
    const reconciled = await handlers.reconcileTasks(
      call("/api/tasks/reconcile", "POST", { alive: [{ taskId: task, attemptId: ATTEMPT }] }),
      deps,
    );
    expect((await json(reconciled)).lost).toEqual([]);
    // La tâche de A est restée à faire, non réservée.
    const stored = (await world.uowFor("user-a").run((tx) => tx.tasks.get(task)))!;
    expect(stored.status).toBe("todo");
    expect(stored.attempt ?? null).toBeNull();
  });

  it("A, lui, réserve sa propre tâche (la répartition fonctionne toujours par entreprise)", async () => {
    const { world, deps, task } = await setup();
    world.currentUser.signIn("user-a");
    const dispatched = await json(
      await handlers.dispatchTasks(call("/api/tasks/dispatch", "POST", { capacity: 10 }), deps),
    );
    expect(dispatched.assignments.map((a: { taskId: Id }) => a.taskId)).toEqual([task]);
  });

  it("journal : B ne voit aucune entrée de A, même avec ses filtres ou son curseur", async () => {
    const { deps, office, task, activityIds } = await setup();
    expect(activityIds.length).toBeGreaterThan(0);
    for (const query of [
      "",
      `?officeId=${office}`,
      `?taskId=${task}`,
      `?before=${activityIds[0]}`,
    ]) {
      const response = await handlers.listActivity(call(`/api/activity${query}`), deps);
      expect((await json(response)).entries, query).toEqual([]);
    }
  });

  it("livrables : B ne voit aucun livrable de A, même avec ses filtres ; A les voit toujours", async () => {
    const { world, deps, office, agent, task } = await setup();
    await world.uowFor("user-a").run((tx) =>
      tx.deliverables.saveAll([
        {
          id: UNKNOWN,
          taskId: task,
          agentId: agent,
          officeId: office,
          workingDirectory: "siege-a",
          path: "plan.md",
          kind: "markdown",
          title: "Plan",
          bytes: 1,
          origin: "created",
          createdAt: 1,
        },
      ]),
    );
    for (const query of [
      "",
      `?officeId=${office}`,
      `?taskId=${task}`,
      `?agentId=${agent}`,
      "?q=plan",
    ]) {
      const response = await handlers.listDeliverables(call(`/api/deliverables${query}`), deps);
      expect(response.status, query).toBe(200);
      expect((await json(response)).deliverables, query).toEqual([]);
    }
    world.currentUser.signIn("user-a");
    const mine = await handlers.listDeliverables(call("/api/deliverables"), deps);
    expect((await json(mine)).deliverables).toHaveLength(1);
  });

  it("événements du bridge : B ne peut pas rattacher de livrable à la tâche de A", async () => {
    const { world, deps, agent, task } = await setup();
    await handlers.relayBridgeEvent(
      call("/api/bridge-events", "POST", {
        type: "task.completed",
        taskId: task,
        agentId: agent,
        attemptId: ATTEMPT,
        result: "x",
        truncated: false,
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          cacheReadInputTokens: 0,
          cacheCreationInputTokens: 0,
          costUsd: 0,
          durationMs: 1,
          numTurns: 1,
        },
        deliverables: [{ path: "a.md", title: "A", bytes: 1, origin: "created" }],
      }),
      deps,
    );
    expect(world.memory.state(world.companyIdOf("user-a")).deliverables).toEqual([]);
    expect(world.memory.state(world.companyIdOf("user-b")).deliverables).toEqual([]);
  });

  it("événements du bridge : B ne peut pas faire avancer la tâche de A (ignoré, sans écriture)", async () => {
    const { world, deps, agent, task } = await setup();
    const before = world.memory.state(world.companyIdOf("user-a")).activity.length;
    const response = await handlers.relayBridgeEvent(
      call("/api/bridge-events", "POST", {
        type: "task.started",
        taskId: task,
        agentId: agent,
        attemptId: ATTEMPT,
      }),
      deps,
    );
    expect((await json(response)).outcome).toBe("ignored");
    const stored = (await world.uowFor("user-a").run((tx) => tx.tasks.get(task)))!;
    expect(stored.status).toBe("todo");
    expect(world.memory.state(world.companyIdOf("user-a")).activity.length).toBe(before);
  });

  it("catalogue : B ne voit pas le profil de A, et son propre profil reste à lui", async () => {
    const { world, deps } = await setup();
    const names = async () =>
      (await json(await handlers.listCatalogue(call("/api/catalogue"), deps))).profiles.map(
        (p: { draft: { name: string } }) => p.draft.name,
      );
    expect(await names()).not.toContain("Léa");
    const created = await handlers.createCustomProfile(
      call("/api/catalogue", "POST", {
        name: "Max",
        jobTitle: "Testeur",
        instructions: "Tu testes.",
        capabilities: ["read"],
        model: "haiku",
        color: "#3b82f6",
      }),
      deps,
    );
    expect(created.status).toBe(201);
    expect(await names()).toContain("Max");
    world.currentUser.signIn("user-a");
    const aNames = await names();
    expect(aNames).toContain("Léa");
    expect(aNames).not.toContain("Max");
  });

  it("workflows : B ne voit ni ne modifie, supprime ou duplique celui de A (404) ; chacun a ses copies", async () => {
    const { world, deps, workflow } = await setup();
    const names = async () =>
      (await json(await handlers.listWorkflows(call("/api/workflows"), deps))).workflows
        .filter((w: { origin: string }) => w.origin === "custom")
        .map((w: { name: string }) => w.name);
    expect(await names()).toEqual([]);
    const path = `/api/workflows/${workflow}`;
    for (const response of [
      await handlers.getWorkflow(call(path), deps, { workflowId: workflow }),
      await handlers.updateWorkflow(call(path, "PATCH", { name: "Piraté" }), deps, {
        workflowId: workflow,
      }),
      await handlers.deleteWorkflow(call(path, "DELETE"), deps, { workflowId: workflow }),
      await handlers.duplicateWorkflow(call(`${path}/duplicate`, "POST", {}), deps, {
        workflowId: workflow,
      }),
    ]) {
      expect(response.status).toBe(404);
      expect((await json(response)).error.code).toBe("not_found");
    }
    // B duplique un workflow par défaut : la copie est à lui seul.
    const copy = await handlers.duplicateWorkflow(
      call("/api/workflows/dev-reviewed/duplicate", "POST", {}),
      deps,
      { workflowId: "dev-reviewed" },
    );
    expect(copy.status).toBe(201);
    expect(await names()).toEqual(["Développement relu (copie)"]);
    world.currentUser.signIn("user-a");
    expect(await names()).toEqual(["Workflow A"]);
  });

  it("outils : B ne voit, ne retire ni ne règle rien de A (404) ; chacun a son catalogue, même sous le même identifiant", async () => {
    const { world, deps, office, agent } = await setup();
    const docs = { kind: "plugin", name: "Docs", path: "plugins/docs" };
    world.currentUser.signIn("user-a");
    expect(
      (await handlers.addCompanyTool(call("/api/company/tools", "POST", docs), deps)).status,
    ).toBe(201);
    world.currentUser.signIn("user-b");
    const tools = async () =>
      (await json(await handlers.listCompanyTools(call("/api/company/tools"), deps))).tools;
    expect(await tools()).toEqual([]);
    const removal = await handlers.removeCompanyTool(
      call("/api/company/tools/docs", "DELETE"),
      deps,
      {
        toolId: "docs",
      },
    );
    expect(removal.status).toBe(404);
    for (const response of [
      await handlers.setOfficeToolAccess(
        call(`/api/offices/${office}/tools`, "PUT", { mode: "explicit", toolIds: ["docs"] }),
        deps,
        { officeId: office },
      ),
      await handlers.setAgentToolAccess(
        call(`/api/agents/${agent}/tools`, "PUT", { mode: "inherit" }),
        deps,
        { agentId: agent },
      ),
      await handlers.getEffectiveTools(call(`/api/agents/${agent}/tools/effective`), deps, {
        agentId: agent,
      }),
    ]) {
      expect(response.status).toBe(404);
    }
    // B ajoute « docs » chez lui : pas de conflit avec A, et A garde le sien.
    const own = await handlers.addCompanyTool(
      call("/api/company/tools", "POST", { ...docs, path: "plugins/docs-b" }),
      deps,
    );
    expect(own.status).toBe(201);
    expect((await tools())[0].path).toBe("plugins/docs-b");
    world.currentUser.signIn("user-a");
    expect((await tools())[0].path).toBe("plugins/docs");
    // Le bureau de A n'a pas bougé.
    const read = await handlers.getOffice(call(`/api/offices/${office}`), deps, {
      officeId: office,
    });
    expect((await json(read)).office.toolAccess).toEqual({ mode: "inherit" });
  });

  it("bureau sans projet : B ne choisit pas le projet d'un bureau de A (404, #138)", async () => {
    const { world, deps, office } = await setup("");
    const response = await handlers.updateOffice(
      call(`/api/offices/${office}`, "PATCH", { workingDirectory: "pirate" }),
      deps,
      { officeId: office },
    );
    expect(response.status).toBe(404);
    world.currentUser.signIn("user-a");
    const read = await handlers.getOffice(call(`/api/offices/${office}`), deps, {
      officeId: office,
    });
    expect((await json(read)).office.workingDirectory).toBe("");
  });

  it("entreprise : chacun a la sienne ; B ne renomme pas celle de A", async () => {
    const { world, deps } = await setup();
    await handlers.updateCompany(call("/api/company", "PATCH", { name: "Entreprise B" }), deps);
    world.currentUser.signIn("user-a");
    const a = await json(await handlers.getCompany(call("/api/company"), deps));
    expect(a.company.name).toBe("Mon entreprise");
  });

  it("A retrouve ses données intactes après toutes les tentatives de B", async () => {
    const { world, deps, office, agent, task } = await setup();
    // Tentatives de B.
    await handlers.updateOffice(call(`/api/offices/${office}`, "PATCH", { name: "Piraté" }), deps, {
      officeId: office,
    });
    await handlers.deleteAgent(call(`/api/agents/${agent}`, "DELETE"), deps, { agentId: agent });
    await handlers.setAgentPermissions(
      call(`/api/agents/${agent}/permissions`, "PUT", {
        levels: { read: "auto", edit: "auto", web: "never", commands: "auto" },
      }),
      deps,
      { agentId: agent },
    );
    await handlers.deleteTask(call(`/api/tasks/${task}`, "DELETE"), deps, { taskId: task });
    world.currentUser.signIn("user-a");
    expect(
      (
        await json(
          await handlers.getOffice(call(`/api/offices/${office}`), deps, { officeId: office }),
        )
      ).office.name,
    ).toBe("Siège A");
    expect(
      (await handlers.getAgent(call(`/api/agents/${agent}`), deps, { agentId: agent })).status,
    ).toBe(200);
    // Les droits de l'agent de A n'ont pas bougé : aucune commande automatique.
    const before = (
      await json(await handlers.getAgent(call(`/api/agents/${agent}`), deps, { agentId: agent }))
    ).agent;
    expect(before.allowedTools).not.toContain("Bash");
    expect(before.allowedTools).not.toContain("Edit");
    expect(
      (await json(await handlers.getTask(call(`/api/tasks/${task}`), deps, { taskId: task }))).task
        .title,
    ).toBe("Tâche A");
  });
});
