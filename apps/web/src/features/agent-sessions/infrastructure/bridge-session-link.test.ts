import {
  MAX_ACTIVITY_DETAIL_LENGTH,
  MAX_EVENT_TEXT_LENGTH,
  MAX_PERMISSION_TITLE_LENGTH,
} from "@open-space/shared/contracts";
import { beforeEach, describe, expect, it } from "vitest";
import type { SessionEvent } from "../domain/session-events";
import { BridgeSessionLink, type ChannelLike, type ChannelMessage } from "./bridge-session-link";

type Signal = { type: "message"; message: ChannelMessage } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage): void {
    for (const l of this.listeners) l({ type: "message", message });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
}

describe("BridgeSessionLink", () => {
  let channel: FakeChannel;
  let events: SessionEvent[];

  beforeEach(() => {
    channel = new FakeChannel();
    events = [];
    new BridgeSessionLink(channel).subscribe((e) => events.push(e));
  });

  describe("événements entrants", () => {
    it("traduit agent.status", () => {
      channel.receive({
        type: "agent.status",
        agentId: "a1",
        activity: "reading",
        detail: "Lit a.ts",
        taskId: "t1",
      });
      expect(events).toEqual([
        { type: "status", agentId: "a1", activity: "reading", detail: "Lit a.ts", taskId: "t1" },
      ]);
    });

    it("agent.status sans détail ni tâche", () => {
      channel.receive({ type: "agent.status", agentId: "a1", activity: "idle" });
      expect(events).toEqual([{ type: "status", agentId: "a1", activity: "idle" }]);
    });

    it("écarte un agent.status invalide (activité inconnue, agent absent, détail non texte)", () => {
      channel.receive({ type: "agent.status", agentId: "a1", activity: "danse" });
      channel.receive({ type: "agent.status", activity: "idle" });
      channel.receive({ type: "agent.status", agentId: "", activity: "idle" });
      channel.receive({ type: "agent.status", agentId: "a1", activity: "idle", detail: 3 });
      channel.receive({ type: "agent.status", agentId: "a1", activity: "idle", taskId: 3 });
      expect(events).toEqual([]);
    });

    it("coupe un détail d'activité trop long", () => {
      channel.receive({
        type: "agent.status",
        agentId: "a1",
        activity: "reading",
        detail: "x".repeat(MAX_ACTIVITY_DETAIL_LENGTH + 50),
      });
      const [event] = events;
      expect(event).toMatchObject({ type: "status" });
      expect((event as { detail: string }).detail).toHaveLength(MAX_ACTIVITY_DETAIL_LENGTH);
    });

    it("conserve en texte brut (jamais interprété) le texte venant du modèle", () => {
      const detail = "<img src=x onerror=alert(1)> **gras** [U+202E]";
      channel.receive({ type: "agent.status", agentId: "a1", activity: "reading", detail });
      expect(events).toEqual([{ type: "status", agentId: "a1", activity: "reading", detail }]);
    });

    it("traduit agent.tool_use avec son entrée", () => {
      channel.receive({
        type: "agent.tool_use",
        agentId: "a1",
        taskId: "t1",
        toolUseId: "u1",
        tool: "Read",
        input: { file_path: "a.ts" },
        truncated: false,
      });
      expect(events).toEqual([
        {
          type: "tool",
          agentId: "a1",
          taskId: "t1",
          toolUseId: "u1",
          tool: "Read",
          input: { file_path: "a.ts" },
        },
      ]);
    });

    it("traduit agent.message et coupe un texte démesuré", () => {
      channel.receive({
        type: "agent.message",
        agentId: "a1",
        taskId: "t1",
        text: "y".repeat(MAX_EVENT_TEXT_LENGTH + 10),
        truncated: true,
      });
      const [event] = events;
      expect((event as { text: string }).text).toHaveLength(MAX_EVENT_TEXT_LENGTH);
    });

    it("écarte un agent.message sans texte", () => {
      channel.receive({ type: "agent.message", agentId: "a1", taskId: "t1", text: 4 });
      expect(events).toEqual([]);
    });

    const validRequest = {
      type: "permission.request",
      requestId: "r1",
      agentId: "a1",
      taskId: "t1",
      toolUseId: "u1",
      tool: "Bash",
      title: "Exécuter : ls",
      detail: "ls -la",
      input: { command: "ls -la" },
      truncated: false,
      expiresAt: 5_000,
    };

    it("traduit permission.request", () => {
      channel.receive(validRequest);
      expect(events).toEqual([
        {
          type: "permission_requested",
          request: {
            requestId: "r1",
            agentId: "a1",
            taskId: "t1",
            toolUseId: "u1",
            tool: "Bash",
            title: "Exécuter : ls",
            detail: "ls -la",
            input: { command: "ls -la" },
            truncated: false,
            expiresAt: 5_000,
          },
        },
      ]);
    });

    it("coupe un titre de demande trop long et signale la troncature", () => {
      channel.receive({ ...validRequest, title: "t".repeat(MAX_PERMISSION_TITLE_LENGTH + 5) });
      const [event] = events as { request: { title: string; truncated: boolean } }[];
      expect(event!.request.title).toHaveLength(MAX_PERMISSION_TITLE_LENGTH);
      expect(event!.request.truncated).toBe(true);
    });

    it("écarte une demande invalide (identifiant, outil, échéance, drapeau)", () => {
      channel.receive({ ...validRequest, requestId: "" });
      channel.receive({ ...validRequest, tool: undefined });
      channel.receive({ ...validRequest, expiresAt: "demain" });
      channel.receive({ ...validRequest, expiresAt: Number.NaN });
      channel.receive({ ...validRequest, truncated: "oui" });
      channel.receive({ ...validRequest, title: 12 });
      expect(events).toEqual([]);
    });

    it("traduit permission.resolved et écarte une issue inconnue", () => {
      channel.receive({
        type: "permission.resolved",
        requestId: "r1",
        agentId: "a1",
        taskId: "t1",
        outcome: "timeout",
      });
      channel.receive({
        type: "permission.resolved",
        requestId: "r1",
        agentId: "a1",
        taskId: "t1",
        outcome: "peut-être",
      });
      expect(events).toEqual([
        {
          type: "permission_resolved",
          requestId: "r1",
          agentId: "a1",
          taskId: "t1",
          outcome: "timeout",
        },
      ]);
    });

    it("traduit task.completed et task.failed en fin de tâche", () => {
      channel.receive({ type: "task.completed", taskId: "t1", agentId: "a1", attemptId: "x" });
      channel.receive({ type: "task.failed", taskId: "t2", agentId: "a2", attemptId: "y" });
      channel.receive({ type: "task.failed", taskId: 7, agentId: "a2" });
      expect(events).toEqual([
        { type: "task_finished", agentId: "a1", taskId: "t1", outcome: "completed" },
        { type: "task_finished", agentId: "a2", taskId: "t2", outcome: "failed" },
      ]);
    });

    it("traduit bridge.snapshot : sessions en cours seulement, entrées invalides écartées", () => {
      channel.receive({
        type: "bridge.snapshot",
        capacity: 2,
        running: [
          { taskId: "t1", agentId: "a1", attemptId: "x", activity: "thinking", detail: "…" },
          { taskId: "t2", agentId: "a2", attemptId: "y", activity: "inconnue" },
          { taskId: "t3", attemptId: "z", activity: "idle" },
          "n'importe quoi",
          null,
        ],
        finished: [{ type: "task.completed", taskId: "t9" }],
      });
      expect(events).toEqual([
        {
          type: "snapshot",
          snapshot: {
            capacity: 2,
            running: [{ agentId: "a1", taskId: "t1", activity: "thinking", detail: "…" }],
          },
        },
      ]);
    });

    it("borne le nombre de sessions d'un snapshot", () => {
      const running = Array.from({ length: 500 }, (_, i) => ({
        taskId: `t${i}`,
        agentId: `a${i}`,
        attemptId: "x",
        activity: "thinking",
      }));
      channel.receive({ type: "bridge.snapshot", capacity: 3, running, finished: [] });
      const [event] = events as unknown as { snapshot: { running: unknown[] } }[];
      expect(event!.snapshot.running.length).toBeLessThanOrEqual(50);
    });

    it("écarte un snapshot dont running n'est pas un tableau ou dont la capacité est invalide", () => {
      channel.receive({ type: "bridge.snapshot", capacity: 2, running: "non", finished: [] });
      channel.receive({ type: "bridge.snapshot", capacity: 0, running: [], finished: [] });
      channel.receive({ type: "bridge.snapshot", capacity: "2", running: [], finished: [] });
      expect(events).toEqual([]);
    });

    it("ignore les messages sans rapport (task.started, error, inconnus)", () => {
      channel.receive({ type: "task.started", taskId: "t1", agentId: "a1", attemptId: "x" });
      channel.receive({ type: "error", message: "oups" });
      channel.receive({ type: "autre" });
      expect(events).toEqual([]);
    });

    it("traduit la perte du canal en unlinked", () => {
      channel.unlink();
      expect(events).toEqual([{ type: "unlinked" }]);
    });
  });

  describe("commandes sortantes", () => {
    it("InterruptAgent → agent.interrupt", () => {
      const link = new BridgeSessionLink(channel);
      expect(link.send({ type: "InterruptAgent", agentId: "a1" })).toBe(true);
      expect(channel.posted).toEqual([{ type: "agent.interrupt", agentId: "a1" }]);
    });

    it("AnswerPermission → permission.response (avec ou sans raison)", () => {
      const link = new BridgeSessionLink(channel);
      link.send({ type: "AnswerPermission", requestId: "r1", allow: true });
      link.send({ type: "AnswerPermission", requestId: "r2", allow: false, message: "non" });
      expect(channel.posted).toEqual([
        { type: "permission.response", requestId: "r1", allow: true },
        { type: "permission.response", requestId: "r2", allow: false, message: "non" },
      ]);
    });

    it("AnswerPermission « toujours » : alwaysAllow part avec un bridge v21 ou plus (#207)", () => {
      for (const version of [21, 22]) {
        channel.posted.length = 0;
        new BridgeSessionLink(channel, () => version).send({
          type: "AnswerPermission",
          requestId: "r1",
          allow: true,
          alwaysAllow: true,
        });
        expect(channel.posted).toEqual([
          { type: "permission.response", requestId: "r1", allow: true, alwaysAllow: true },
        ]);
      }
    });

    it("AnswerPermission « toujours » : un bridge v20 ou de version inconnue reçoit un simple accord", () => {
      for (const version of [20, 18, null]) {
        channel.posted.length = 0;
        new BridgeSessionLink(channel, () => version).send({
          type: "AnswerPermission",
          requestId: "r1",
          allow: true,
          alwaysAllow: true,
        });
        expect(channel.posted).toEqual([
          { type: "permission.response", requestId: "r1", allow: true },
        ]);
      }
    });

    it("sans version fournie, le drapeau n'est jamais envoyé", () => {
      new BridgeSessionLink(channel).send({
        type: "AnswerPermission",
        requestId: "r1",
        allow: true,
        alwaysAllow: true,
      });
      expect(channel.posted).toEqual([
        { type: "permission.response", requestId: "r1", allow: true },
      ]);
    });

    it("renvoie false quand le canal refuse", () => {
      channel.open = false;
      expect(new BridgeSessionLink(channel).send({ type: "InterruptAgent", agentId: "a1" })).toBe(
        false,
      );
    });
  });

  it("le désabonnement se propage au canal", () => {
    const link = new BridgeSessionLink(channel);
    const seen: SessionEvent[] = [];
    const off = link.subscribe((e) => seen.push(e));
    off();
    channel.unlink();
    expect(seen).toEqual([]);
  });
});
