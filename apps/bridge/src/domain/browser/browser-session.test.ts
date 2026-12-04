import type { BrowserActionKind, BrowserActionOutcome } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { BrowserSession, MAX_JOURNAL_ENTRIES, type BrowserJournalEntry } from "./browser-session";

const session = () => new BrowserSession({ agentId: "a1", taskId: "t1" });
const entry = (
  actionId: string,
  outcome: BrowserActionOutcome = "done",
  kind: BrowserActionKind = "click",
): BrowserJournalEntry => ({
  actionId,
  kind,
  url: "https://example.com/",
  outcome,
  timestamp: 1,
});

describe("BrowserSession : états", () => {
  it("démarre inactive, sans journal", () => {
    const s = session();
    expect(s.state).toBe("idle");
    expect(s.journal()).toEqual([]);
    expect(s.agentId).toBe("a1");
    expect(s.taskId).toBe("t1");
  });

  it("idle → starting → active, une seule fois", () => {
    const s = session();
    expect(s.beginLaunch()).toBe(true);
    expect(s.state).toBe("starting");
    expect(s.beginLaunch()).toBe(false);
    expect(s.markActive("https://example.com/")).toBe(true);
    expect(s.state).toBe("active");
    expect(s.url).toBe("https://example.com/");
    expect(s.beginLaunch()).toBe(false);
  });

  it("un lancement raté revient à idle et peut être retenté", () => {
    const s = session();
    s.beginLaunch();
    s.launchFailed();
    expect(s.state).toBe("idle");
    expect(s.beginLaunch()).toBe(true);
  });

  it("markActive n'a d'effet que pendant le lancement", () => {
    const s = session();
    expect(s.markActive("https://example.com/")).toBe(false);
    expect(s.state).toBe("idle");
  });

  it("l'URL courante se met à jour pendant que l'agent pilote", () => {
    const s = session();
    s.beginLaunch();
    s.markActive("about:blank");
    s.navigatedTo("https://example.com/b");
    expect(s.url).toBe("https://example.com/b");
  });

  it("stop : tout état vivant → stopped, puis plus aucun lancement", () => {
    for (const prepare of [
      (_s: BrowserSession) => undefined,
      (s: BrowserSession) => void s.beginLaunch(),
      (s: BrowserSession) => {
        s.beginLaunch();
        s.markActive("about:blank");
      },
    ]) {
      const s = session();
      prepare(s);
      expect(s.stop()).toBe(true);
      expect(s.state).toBe("stopped");
      expect(s.stop()).toBe(false);
      expect(s.beginLaunch()).toBe(false);
    }
  });

  it("end : retour à idle, définitif (plus de lancement ni d'arrêt)", () => {
    const s = session();
    s.beginLaunch();
    s.markActive("about:blank");
    expect(s.end()).toBe("active");
    expect(s.state).toBe("idle");
    expect(s.ended).toBe(true);
    expect(s.beginLaunch()).toBe(false);
    expect(s.stop()).toBe(false);
    expect(s.end()).toBe("idle");
  });

  it("end après stop mémorise l'état d'avant la fin", () => {
    const s = session();
    s.stop();
    expect(s.end()).toBe("stopped");
    expect(s.state).toBe("idle");
  });
});

describe("BrowserSession : actionId et journal", () => {
  it("génère des actionId distincts", () => {
    const s = session();
    const ids = [s.nextActionId(), s.nextActionId(), s.nextActionId()];
    expect(new Set(ids).size).toBe(3);
  });

  it("garde les entrées dans l'ordre d'arrivée", () => {
    const s = session();
    s.record(entry("x1"));
    s.record(entry("x2"));
    expect(s.journal().map((e) => e.actionId)).toEqual(["x1", "x2"]);
  });

  it("remplace en place l'entrée de même actionId (action sensible en deux temps)", () => {
    const s = session();
    s.record(entry("x1", "awaiting_permission"));
    s.record(entry("x2"));
    s.record(entry("x1", "done"));
    expect(s.journal().map((e) => [e.actionId, e.outcome])).toEqual([
      ["x1", "done"],
      ["x2", "done"],
    ]);
  });

  it(`borne le journal à ${MAX_JOURNAL_ENTRIES} entrées, les plus récentes`, () => {
    expect(MAX_JOURNAL_ENTRIES).toBe(50);
    const s = session();
    for (let i = 1; i <= 60; i += 1) s.record(entry(`x${i}`));
    const ids = s.journal().map((e) => e.actionId);
    expect(ids).toHaveLength(50);
    expect(ids[0]).toBe("x11");
    expect(ids.at(-1)).toBe("x60");
  });

  it("le journal rendu est une copie", () => {
    const s = session();
    s.record(entry("x1"));
    (s.journal() as BrowserJournalEntry[]).pop();
    expect(s.journal()).toHaveLength(1);
  });
});

describe("BrowserSession : demandes d'accord en attente", () => {
  it("retient les demandes de la session et les oublie à leur résolution", () => {
    const s = session();
    s.addPendingRequest("r1");
    s.addPendingRequest("r2");
    expect(s.pendingRequests()).toEqual(["r1", "r2"]);
    s.removePendingRequest("r1");
    expect(s.pendingRequests()).toEqual(["r2"]);
  });
});
