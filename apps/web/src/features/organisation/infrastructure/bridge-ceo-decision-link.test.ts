import { describe, expect, it } from "vitest";
import type { CeoNotice } from "../application/ceo-decision-link";
import { BridgeCeoDecisionLink, toCeoNotice } from "./bridge-ceo-decision-link";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  open = true;
  readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    if (!this.open) return false;
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of [...this.listeners])
      l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of [...this.listeners]) l({ type: "unlinked" });
  }
}

const ids = { requestId: "req-1", taskId: "task-1" };

describe("toCeoNotice (couche anti-corruption des événements ceo.*)", () => {
  it("lit ceo.thinking", () => {
    expect(toCeoNotice({ type: "ceo.thinking", ...ids })).toEqual({ type: "thinking", ...ids });
  });

  it("ignore ceo.thinking sans requestId ou taskId lisibles", () => {
    expect(toCeoNotice({ type: "ceo.thinking", requestId: 3, taskId: "t" })).toBeNull();
    expect(toCeoNotice({ type: "ceo.thinking", requestId: "r", taskId: "" })).toBeNull();
    expect(toCeoNotice({ type: "ceo.thinking", requestId: "a b", taskId: "t" })).toBeNull();
  });

  it("lit une décision assign (texte rogné, consigne vide retirée)", () => {
    expect(
      toCeoNotice({
        type: "ceo.decided",
        ...ids,
        decision: { kind: "assign", agentId: "a1", reason: "  Front.  ", reformulatedPrompt: " " },
      }),
    ).toEqual({
      type: "decided",
      ...ids,
      decision: { kind: "assign", agentId: "a1", reason: "Front." },
    });
    expect(
      toCeoNotice({
        type: "ceo.decided",
        ...ids,
        decision: { kind: "assign", agentId: "a1", reason: "ok", reformulatedPrompt: "Corrige" },
      }),
    ).toMatchObject({ decision: { reformulatedPrompt: "Corrige" } });
  });

  it("lit une décision hire", () => {
    expect(
      toCeoNotice({
        type: "ceo.decided",
        ...ids,
        decision: { kind: "hire", suggestedRole: "Designer UI", reason: "Personne" },
      }),
    ).toEqual({
      type: "decided",
      ...ids,
      decision: { kind: "hire", suggestedRole: "Designer UI", reason: "Personne" },
    });
  });

  it.each([
    ["sorte inconnue", { kind: "delete", reason: "x" }],
    ["justification vide", { kind: "assign", agentId: "a1", reason: "  " }],
    ["justification trop longue", { kind: "assign", agentId: "a1", reason: "x".repeat(501) }],
    ["agent absent", { kind: "assign", reason: "ok" }],
    ["rôle vide", { kind: "hire", suggestedRole: "", reason: "ok" }],
    ["rôle trop long", { kind: "hire", suggestedRole: "r".repeat(81), reason: "ok" }],
    [
      "consigne trop longue",
      { kind: "assign", agentId: "a1", reason: "ok", reformulatedPrompt: "p".repeat(8001) },
    ],
    ["pas un objet", "assign"],
  ])("une décision illisible (%s) devient un échec invalid_decision", (_label, decision) => {
    expect(toCeoNotice({ type: "ceo.decided", ...ids, decision })).toMatchObject({
      type: "failed",
      ...ids,
      reason: "invalid_decision",
    });
  });

  it("ignore ceo.decided dont les identifiants sont illisibles", () => {
    expect(
      toCeoNotice({
        type: "ceo.decided",
        requestId: 1,
        taskId: "t",
        decision: { kind: "hire", suggestedRole: "r", reason: "x" },
      }),
    ).toBeNull();
  });

  it("lit ceo.failed ; une raison inconnue devient execution_error", () => {
    expect(
      toCeoNotice({ type: "ceo.failed", ...ids, reason: "ceo_busy", message: "occupé" }),
    ).toEqual({ type: "failed", ...ids, reason: "ceo_busy", message: "occupé" });
    expect(toCeoNotice({ type: "ceo.failed", ...ids, reason: "???", message: 5 })).toEqual({
      type: "failed",
      ...ids,
      reason: "execution_error",
      message: "",
    });
  });

  it("ignore les autres messages", () => {
    expect(toCeoNotice({ type: "task.started", ...ids })).toBeNull();
  });
});

describe("BridgeCeoDecisionLink", () => {
  const request = {
    requestId: "req-1",
    task: { id: "task-1", title: "Corriger", description: "Le bouton" },
    team: [
      {
        agentId: "a1",
        name: "Camille",
        role: "Développeuse front",
        officeId: "o1",
        officeName: "Studio Web",
        project: "site",
        busy: false,
      },
    ],
    model: "",
  };

  it("envoie ceo.decide avec toute la demande", () => {
    const channel = new FakeChannel();
    expect(new BridgeCeoDecisionLink(channel).decide(request)).toBe(true);
    expect(channel.posted).toEqual([{ type: "ceo.decide", ...request }]);
  });

  it("renvoie false quand l'ordinateur n'est pas relié", () => {
    const channel = new FakeChannel();
    channel.open = false;
    expect(new BridgeCeoDecisionLink(channel).decide(request)).toBe(false);
  });

  it("transmet les notices, la perte du lien, et ignore les messages rejoués ou étrangers", () => {
    const channel = new FakeChannel();
    const notices: CeoNotice[] = [];
    const stop = new BridgeCeoDecisionLink(channel).subscribe((n) => notices.push(n));
    channel.receive({ type: "ceo.thinking", ...ids });
    channel.receive({ type: "ceo.thinking", ...ids }, true);
    channel.receive({ type: "agent.status" });
    channel.unlink();
    expect(notices).toEqual([{ type: "thinking", ...ids }, { type: "unlinked" }]);
    stop();
    channel.receive({ type: "ceo.thinking", ...ids });
    expect(notices).toHaveLength(2);
  });
});
