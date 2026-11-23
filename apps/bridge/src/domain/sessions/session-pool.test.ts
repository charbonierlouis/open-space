import { describe, expect, it } from "vitest";
import { AgentSession } from "./agent-session";
import { SessionPool } from "./session-pool";
import type { SessionSpec } from "./session-spec";

const spec = (agentId: string): SessionSpec => ({
  agentId,
  systemPrompt: "",
  model: "",
  allowedTools: [],
  toolApproval: "ask_always",
  workingDirectory: "projet",
});

const session = (agentId: string, taskId: string) => new AgentSession(taskId, spec(agentId));

describe("AgentSession", () => {
  it("expose l'agent et la tâche, et n'est pas terminée au départ", () => {
    const s = session("a1", "t1");
    expect(s.agentId).toBe("a1");
    expect(s.taskId).toBe("t1");
    expect(s.finished).toBe(false);
  });

  it("finish est idempotent : un seul événement final", () => {
    const s = session("a1", "t1");
    expect(s.finish()).toBe(true);
    expect(s.finish()).toBe(false);
    expect(s.finished).toBe(true);
  });
});

describe("SessionPool — admission", () => {
  it("admet une tâche quand il y a de la place", () => {
    expect(new SessionPool(2).admit("t1", "a1")).toBeNull();
  });

  it("refuse tout pendant l'arrêt du bridge (capacity_reached)", () => {
    const pool = new SessionPool(2);
    pool.beginClosing();
    expect(pool.closing).toBe(true);
    expect(pool.admit("t1", "a1")).toEqual({
      reason: "capacity_reached",
      message: "bridge en cours d'arrêt",
    });
  });

  it("refuse un taskId déjà en cours, même sur un autre agent", () => {
    const pool = new SessionPool(3);
    pool.register(session("a1", "t1"));
    expect(pool.admit("t1", "a2")).toEqual({
      reason: "task_already_running",
      message: "la tâche t1 est déjà en cours",
    });
  });

  it("refuse un agent occupé", () => {
    const pool = new SessionPool(3);
    pool.register(session("a1", "t1"));
    expect(pool.admit("t2", "a1")).toEqual({
      reason: "agent_busy",
      message: "l'agent a1 exécute déjà une tâche",
    });
  });

  it("refuse un agent dont la tâche interrompue n'est pas encore arrêtée", () => {
    const pool = new SessionPool(3);
    const s = session("a1", "t1");
    pool.register(s);
    pool.finish(s);
    pool.markStopping(s);
    expect(pool.admit("t2", "a1")).toEqual({
      reason: "agent_busy",
      message: "l'agent a1 termine encore sa tâche précédente",
    });
    pool.release(s);
    expect(pool.admit("t2", "a1")).toBeNull();
  });

  it("refuse au-delà de la capacité", () => {
    const pool = new SessionPool(1);
    pool.register(session("a1", "t1"));
    expect(pool.admit("t2", "a2")).toEqual({
      reason: "capacity_reached",
      message: "limite de 1 agent(s) simultané(s) atteinte",
    });
  });

  it("la capacité compte les sessions interrompues pas encore arrêtées", () => {
    const pool = new SessionPool(1);
    const s = session("a1", "t1");
    pool.register(s);
    pool.finish(s);
    expect(pool.admit("t2", "a2")).toBeNull();
    pool.markStopping(s);
    expect(pool.admit("t2", "a2")?.reason).toBe("capacity_reached");
    pool.release(s);
    expect(pool.admit("t2", "a2")).toBeNull();
  });

  it("ordre des refus : task_already_running, agent_busy puis capacity_reached", () => {
    const pool = new SessionPool(1);
    pool.register(session("a1", "t1"));
    expect(pool.admit("t1", "a1")?.reason).toBe("task_already_running");
    expect(pool.admit("t2", "a1")?.reason).toBe("agent_busy");
    expect(pool.admit("t2", "a2")?.reason).toBe("capacity_reached");
  });
});

describe("SessionPool — cycle de vie", () => {
  it("enregistre, retrouve et liste les sessions actives", () => {
    const pool = new SessionPool(3);
    const s1 = session("a1", "t1");
    const s2 = session("a2", "t2");
    pool.register(s1);
    pool.register(s2);
    expect(pool.get("a1")).toBe(s1);
    expect(pool.get("inconnu")).toBeUndefined();
    expect(pool.activeCount).toBe(2);
    expect(pool.activeSessions()).toEqual([s1, s2]);
  });

  it("finish libère le slot, une seule fois", () => {
    const pool = new SessionPool(3);
    const s = session("a1", "t1");
    pool.register(s);
    expect(pool.finish(s)).toBe(true);
    expect(pool.activeCount).toBe(0);
    expect(pool.get("a1")).toBeUndefined();
    expect(pool.finish(s)).toBe(false);
  });

  it("finish d'une ancienne session ne libère pas le slot d'une nouvelle session du même agent", () => {
    const pool = new SessionPool(3);
    const old = session("a1", "t1");
    pool.register(old);
    pool.finish(old);
    const next = session("a1", "t2");
    pool.register(next);
    expect(pool.finish(old)).toBe(false);
    expect(pool.get("a1")).toBe(next);
  });

  it("release ignore une session qui n'est plus celle en arrêt", () => {
    const pool = new SessionPool(3);
    const s = session("a1", "t1");
    pool.register(s);
    pool.finish(s);
    pool.markStopping(s);
    pool.release(session("a1", "autre"));
    expect(pool.stoppingCount).toBe(1);
    pool.release(s);
    expect(pool.stoppingCount).toBe(0);
  });
});
