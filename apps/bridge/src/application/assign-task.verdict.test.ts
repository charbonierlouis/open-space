import { MISSING_VERDICT_COMMENT, type TaskUsage } from "@open-space/shared/domain";
import { describe, expect, it, vi } from "vitest";
import { VERDICT_TOOL_NAME } from "../domain/sessions/step-verdict";
import type { FakeLaunch } from "../testing/fake-agent-session-launcher";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { assignCommand, createHarness } from "../testing/session-harness";

const usage: TaskUsage = {
  inputTokens: 1,
  outputTokens: 2,
  cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4,
  costUsd: 0.01,
  durationMs: 12,
  numTurns: 2,
};

/** Lance une étape et renvoie le harnais et la session simulée. */
function start(stepKind?: "work" | "check") {
  const h = createHarness();
  h.core.assignTask.execute(assignCommand(stepKind ? { stepKind } : {}));
  return { h, launch: h.launcher.launches[0]! as FakeLaunch };
}

async function completedEvent(h: ReturnType<typeof createHarness>) {
  await vi.waitFor(() => expect(h.publisher.ofKind("TaskCompleted")).toHaveLength(1));
  return h.publisher.ofKind("TaskCompleted")[0]!;
}

const ok = { verdict: "ok", comment: "Rien à signaler." };
const ko = { verdict: "ko", comment: "Il manque un test." };

describe("AssignTask — étape de contrôle (verdict)", () => {
  it("transmet la sorte d'étape au moteur (work par défaut)", () => {
    expect(start().launch.request.stepKind).toBe("work");
    expect(start("check").launch.request.stepKind).toBe("check");
  });

  it("contrôle sans verdict : KO manquant", async () => {
    const { h, launch } = start("check");
    launch.push({ kind: "completed", result: "fini", usage });
    expect((await completedEvent(h)).verdict).toEqual({
      outcome: "ko",
      comment: MISSING_VERDICT_COMMENT,
      missing: true,
    });
  });

  it("verdict valide : accepté et porté par TaskCompleted", async () => {
    const { h, launch } = start("check");
    expect(launch.callbacks.recordVerdict(ok)).toEqual({ accepted: true });
    launch.push({ kind: "completed", result: "fini", usage });
    expect((await completedEvent(h)).verdict).toEqual({
      outcome: "ok",
      comment: "Rien à signaler.",
      missing: false,
    });
  });

  it("verdict invalide seul : refusé avec un message, KO manquant à la fin", async () => {
    const { h, launch } = start("check");
    const res = launch.callbacks.recordVerdict({ verdict: "peut-être", comment: "x" });
    expect(res).toMatchObject({ accepted: false, message: expect.any(String) });
    launch.push({ kind: "completed", result: "fini", usage });
    expect((await completedEvent(h)).verdict).toMatchObject({ outcome: "ko", missing: true });
  });

  it("valide puis invalide : le verdict valide est gardé", async () => {
    const { h, launch } = start("check");
    launch.callbacks.recordVerdict(ko);
    expect(launch.callbacks.recordVerdict({ verdict: "ok", comment: "" }).accepted).toBe(false);
    launch.push({ kind: "completed", result: "fini", usage });
    expect((await completedEvent(h)).verdict).toEqual({
      outcome: "ko",
      comment: "Il manque un test.",
      missing: false,
    });
  });

  it("ko puis ok : le dernier verdict valide l'emporte", async () => {
    const { h, launch } = start("check");
    launch.callbacks.recordVerdict(ko);
    launch.callbacks.recordVerdict(ok);
    launch.push({ kind: "completed", result: "fini", usage });
    expect((await completedEvent(h)).verdict).toMatchObject({ outcome: "ok", missing: false });
  });

  it("échec d'exécution : task.failed sans verdict, même après un verdict valide", async () => {
    const { h, launch } = start("check");
    launch.callbacks.recordVerdict(ok);
    launch.push({ kind: "failed", reason: "execution_error", message: "boum" });
    await vi.waitFor(() => expect(h.publisher.ofKind("TaskFailed")).toHaveLength(1));
    expect(h.publisher.ofKind("TaskFailed")[0]).not.toHaveProperty("verdict");
    expect(h.publisher.ofKind("TaskCompleted")).toHaveLength(0);
  });

  it("un verdict reçu après la fin est ignoré (refusé)", async () => {
    const { h, launch } = start("check");
    launch.push({ kind: "completed", result: "fini", usage });
    await completedEvent(h);
    expect(launch.callbacks.recordVerdict(ok).accepted).toBe(false);
  });

  it("le journal des fins rejoue le verdict dans l'instantané", async () => {
    const { h, launch } = start("check");
    launch.callbacks.recordVerdict(ko);
    launch.push({ kind: "completed", result: "fini", usage });
    await completedEvent(h);
    const to = new RecordingEventPublisher();
    h.core.snapshotSessions.execute(to);
    const snapshot = to.ofKind("SessionsSnapshot")[0]!;
    expect(snapshot.finished[0]).toMatchObject({
      kind: "TaskCompleted",
      verdict: { outcome: "ko", comment: "Il manque un test.", missing: false },
    });
  });

  it("garde : l'outil de verdict est auto-approuvé pour un contrôle seulement", async () => {
    const check = start("check");
    expect(await check.launch.callbacks.guard({ tool: VERDICT_TOOL_NAME, input: ok })).toEqual({
      decision: "none",
    });
    // Ne contourne rien d'autre : les autres outils non autorisés restent à demander.
    check.launch.callbacks.reportMcpServers([
      { name: "autre", status: "connected", source: "user", readOnlyTools: [] },
    ]);
    expect(await check.launch.callbacks.guard({ tool: "Bash", input: { command: "ls" } })).toEqual({
      decision: "ask",
    });
    expect(
      await check.launch.callbacks.guard({ tool: "mcp__autre__submit_verdict", input: ok }),
    ).toEqual({ decision: "ask" });
    const work = start("work");
    expect(await work.launch.callbacks.guard({ tool: VERDICT_TOOL_NAME, input: ok })).toEqual({
      decision: "ask",
    });
  });
});

describe("AssignTask — étape de travail (work)", () => {
  it("jamais de verdict, même si l'agent en soumet un", async () => {
    const { h, launch } = start("work");
    expect(launch.callbacks.recordVerdict(ok).accepted).toBe(false);
    launch.push({ kind: "completed", result: "fini", usage });
    expect(await completedEvent(h)).not.toHaveProperty("verdict");
  });

  it("sans stepKind : même comportement que work", async () => {
    const { h, launch } = start();
    launch.push({ kind: "completed", result: "fini", usage });
    expect(await completedEvent(h)).not.toHaveProperty("verdict");
  });
});
