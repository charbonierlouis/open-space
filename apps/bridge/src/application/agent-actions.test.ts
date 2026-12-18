import { AGENT_ACTION_TIMEOUT_MS, type AgentActionOutcome } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { organisationContext } from "../testing/organisation-fixtures";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness, settle } from "../testing/session-harness";

const CREATED: AgentActionOutcome = {
  status: "done",
  result: { kind: "create_task", taskId: "t9", taskStatus: "todo", officeId: "o2" },
};
const refused = (
  code: "invalid_action" | "unavailable" | "budget_exhausted",
  message = `refus ${code}`,
): AgentActionOutcome => ({ status: "refused", code, message });

function start(over: { remaining?: number; connections?: string[] } = {}) {
  const h = createHarness();
  h.agentActionAudience.open = over.connections ?? ["c1"];
  h.core.assignTask.execute(
    assignCommand({
      organisation: organisationContext({ remainingTaskCreations: over.remaining ?? 5 }),
    }),
  );
  const launch = h.launcher.launches[0]!;
  const org = launch.callbacks.organisation!;
  const requested = () => h.publisher.ofKind("AgentActionRequested");
  return { h, launch, org, requested };
}

const input = { title: "Écrire la doc", agentId: "a2" };

describe("outil create_task — aller-retour avec le site (#212)", () => {
  it("diffuse agent.action (tâche source, tentative, agent demandeur, action validée) et attend", async () => {
    const { org, requested } = start();
    let settled = false;
    const call = org.createTask({ ...input, extra: "retiré" }).then((r) => {
      settled = true;
      return r;
    });
    await settle();
    expect(requested()).toEqual([
      {
        kind: "AgentActionRequested",
        requestId: "req-1",
        taskId: "t1",
        attemptId: "at1",
        agentId: "a1",
        action: { kind: "create_task", title: "Écrire la doc", agentId: "a2" },
      },
    ]);
    expect(settled).toBe(false);
    void call;
  });

  it("rend l'identifiant, le statut et le bureau de la tâche créée, sans erreur d'outil", async () => {
    const { h, org } = start();
    const call = org.createTask(input);
    expect(h.core.agentActions.answer("c1", "req-1", CREATED)).toBe("accepted");
    const result = await call;
    expect(result.ok).toBe(true);
    expect(result).toMatchObject({ text: expect.stringContaining("t9") });
    expect(result).toMatchObject({ text: expect.stringContaining("Ingénierie") });
  });

  it("une entrée invalide est refusée avant toute émission (rien n'est publié, budget intact)", async () => {
    const { org, requested } = start();
    const result = await org.createTask({ title: "" });
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/titre/) });
    expect(requested()).toHaveLength(0);
    expect(org.listTeam()).toMatchObject({ ok: true, text: expect.stringMatching(/5 tâche/) });
  });

  it("aucune connexion v23 : erreur claire immédiate, rien n'est émis, budget intact", async () => {
    const { org, requested } = start({ connections: [] });
    const result = await org.createTask(input);
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/connect/i) });
    expect(requested()).toHaveLength(0);
    expect(org.listTeam()).toMatchObject({ text: expect.stringMatching(/5 tâche/) });
  });

  it("une seule action en attente par session", async () => {
    const { h, org, requested } = start();
    void org.createTask(input);
    const second = await org.createTask({ title: "Autre" });
    expect(second).toMatchObject({ ok: false, message: expect.stringMatching(/en cours/) });
    expect(requested()).toHaveLength(1);
    h.core.agentActions.answer("c1", "req-1", CREATED);
    await settle();
    void org.createTask({ title: "Après" });
    expect(requested()).toHaveLength(2);
  });

  it("budget local : chaque demande émise décompte, même sans issue ; au-delà, refus local", async () => {
    const { h, org, requested } = start({ remaining: 1 });
    const first = org.createTask(input);
    h.scheduler.fireAll();
    await first;
    const second = await org.createTask(input);
    expect(second).toMatchObject({ ok: false, message: expect.stringMatching(/budget|plus de/i) });
    expect(requested()).toHaveLength(1);
  });

  it("budget local : un refus définitif du serveur rend l'unité, « unavailable » la décompte", async () => {
    const { h, org } = start({ remaining: 1 });
    const first = org.createTask(input);
    h.core.agentActions.answer("c1", "req-1", refused("invalid_action"));
    await first;
    expect(org.listTeam()).toMatchObject({ text: expect.stringMatching(/1 tâche/) });
    const second = org.createTask(input);
    h.core.agentActions.answer("c1", "req-2", refused("unavailable"));
    await second;
    expect(await org.createTask(input)).toMatchObject({
      ok: false,
      message: expect.stringMatching(/budget|plus de/i),
    });
  });

  it("le budget affiché par list_team suit les demandes émises", async () => {
    const { h, org } = start();
    void org.createTask(input);
    h.core.agentActions.answer("c1", "req-1", CREATED);
    await settle();
    expect(org.listTeam()).toMatchObject({ text: expect.stringMatching(/4 tâche/) });
  });

  it("délai de 30 s : erreur d'outil claire (la tâche a peut-être été créée), réponse tardive ignorée", async () => {
    const { h, org } = start();
    const call = org.createTask(input);
    expect(h.scheduler.pendingDelays).toContain(AGENT_ACTION_TIMEOUT_MS);
    h.scheduler.fireAll();
    const result = await call;
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/peut-être/) });
    expect(h.core.agentActions.answer("c1", "req-1", CREATED)).toBe("ignored");
  });

  it("un refus du serveur est rendu comme erreur d'outil avec son message", async () => {
    const { h, org } = start();
    const call = org.createTask(input);
    h.core.agentActions.answer(
      "c1",
      "req-1",
      refused("invalid_action", "Titre vide côté serveur."),
    );
    expect(await call).toMatchObject({
      ok: false,
      message: expect.stringContaining("Titre vide côté serveur."),
    });
  });

  it("la première réponse définitive l'emporte ; les suivantes sont ignorées sans erreur", async () => {
    const { h, org } = start({ connections: ["c1", "c2"] });
    const call = org.createTask(input);
    expect(h.core.agentActions.answer("c2", "req-1", CREATED)).toBe("accepted");
    expect(h.core.agentActions.answer("c1", "req-1", CREATED)).toBe("ignored");
    expect(await call).toMatchObject({ ok: true });
  });

  it("requestId inconnu : ignoré", () => {
    const { h } = start();
    expect(h.core.agentActions.answer("c1", "inconnu", CREATED)).toBe("ignored");
  });

  it("résultat d'une autre sorte que la demande : invalide, la demande reste en attente", async () => {
    const { h, org } = start();
    const call = org.createTask(input);
    const other = {
      status: "done",
      result: { kind: "autre", taskId: "t", taskStatus: "todo", officeId: "o" },
    } as unknown as AgentActionOutcome;
    expect(h.core.agentActions.answer("c1", "req-1", other)).toBe("invalid");
    expect(h.core.agentActions.answer("c1", "req-1", CREATED)).toBe("accepted");
    expect(await call).toMatchObject({ ok: true });
  });

  it("unavailable n'est pas définitif : un autre onglet peut encore créer la tâche", async () => {
    const { h, org } = start({ connections: ["c1", "c2"] });
    const call = org.createTask(input);
    h.core.agentActions.answer("c1", "req-1", refused("unavailable"));
    await settle();
    expect(h.core.agentActions.answer("c2", "req-1", CREATED)).toBe("accepted");
    expect(await call).toMatchObject({ ok: true });
  });

  it("unavailable de toutes les connexions qui ont reçu la demande : refus rendu au modèle", async () => {
    const { h, org } = start({ connections: ["c1", "c2"] });
    const call = org.createTask(input);
    h.core.agentActions.answer("c1", "req-1", refused("unavailable"));
    h.core.agentActions.answer("c2", "req-1", refused("unavailable"));
    expect(await call).toMatchObject({
      ok: false,
      message: expect.stringMatching(/injoignable|joindre|indispon/i),
    });
  });

  it("une connexion fermée n'est plus attendue", async () => {
    const { h, org } = start({ connections: ["c1", "c2"] });
    const call = org.createTask(input);
    h.core.agentActions.answer("c1", "req-1", refused("unavailable"));
    h.core.agentActions.connectionClosed("c2");
    expect(await call).toMatchObject({ ok: false });
  });

  it("à une nouvelle connexion, la demande en attente est rejouée à elle seule et elle devient attendue", async () => {
    const { h, org, requested } = start();
    const call = org.createTask(input);
    const late = new RecordingEventPublisher();
    h.core.agentActions.replayTo("c2", late);
    expect(late.ofKind("AgentActionRequested")).toEqual(requested());
    h.core.agentActions.answer("c1", "req-1", refused("unavailable"));
    await settle();
    expect(h.core.agentActions.answer("c2", "req-1", CREATED)).toBe("accepted");
    expect(await call).toMatchObject({ ok: true });
  });

  it("rien à rejouer sans demande en attente", () => {
    const { h } = start();
    const late = new RecordingEventPublisher();
    h.core.agentActions.replayTo("c2", late);
    expect(late.events).toEqual([]);
  });

  it("la fin de la session annule la demande : erreur d'outil, réponse tardive ignorée, plus de rejeu", async () => {
    const { h, org } = start();
    const call = org.createTask(input);
    h.core.interruptAgent.execute("a1");
    expect(await call).toMatchObject({ ok: false });
    expect(h.core.agentActions.answer("c1", "req-1", CREATED)).toBe("ignored");
    const late = new RecordingEventPublisher();
    h.core.agentActions.replayTo("c2", late);
    expect(late.events).toEqual([]);
  });

  it("n'émet rien après la fin de la session", async () => {
    const { h, org, requested } = start();
    h.core.interruptAgent.execute("a1");
    const result = await org.createTask(input);
    expect(result).toMatchObject({ ok: false });
    expect(requested()).toHaveLength(0);
  });
});
