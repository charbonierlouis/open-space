import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeConnector } from "@open-space/shared/domain";
import {
  INITIAL_CONNECTORS_STATE,
  applyConnectorsEvent,
  type ConnectorsEvent,
} from "@/features/organisation/application/claude-connectors-state";
import { autoAllowedServers } from "@/features/organisation/domain/connector-trust";
import { composeClaudeConnectors } from "@/features/organisation/ui/compose-claude-connectors";
import {
  claudeConnectorsView,
  connectorNoticeView,
  type ConnectorRowView,
} from "@/features/organisation/ui/claude-connectors-view";
import { LiveSessions } from "@/features/agent-sessions/application/live-sessions";
import { journalLine } from "@/features/agent-sessions/ui/agent-live-view";
import { trustConnectorAndAnswer } from "@/features/agent-sessions/ui/connector-trust-flow";
import { FakeClock } from "../../testing/fake-clock";
import { FakeSessionLink } from "../../testing/fake-session-link";
import { connectorTrustOffer, trustAdapter } from "./connector-trust-composition";

// Parcours d'activation de l'autorisation automatique (#298) : le vrai canal vers le bridge (simulé), le
// vrai état, la vraie vue et le vrai flux de la demande ; ce que l'écran ferait, sans React.

type ChannelLike = Parameters<typeof composeClaudeConnectors>[0];
type ChannelMessage = Parameters<ChannelLike["post"]>[0];
type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

class FakeChannel implements ChannelLike {
  readonly posted: ChannelMessage[] = [];
  private readonly listeners = new Set<(signal: Signal) => void>();
  subscribe(listener: (signal: Signal) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  post(message: ChannelMessage): boolean {
    this.posted.push(message);
    return true;
  }
  receive(message: ChannelMessage): void {
    for (const listener of this.listeners) listener({ type: "message", message });
  }
}

const slack = {
  name: "slack",
  scope: "user",
  removable: true,
  transport: "http",
  url: "https://mcp.slack.com/mcp",
  status: "connected",
} as const;
const wiki = {
  name: "wiki",
  scope: "managed",
  removable: false,
  transport: "http",
  url: "https://wiki.example/mcp",
  status: "connected",
} as const;

const listed = (connectors: readonly Record<string, unknown>[]): ChannelMessage => ({
  type: "connectors.listed",
  state: "ok",
  truncated: false,
  connectors: [...connectors],
});

function setup(trustSupported = true) {
  const channel = new FakeChannel();
  const bridge = composeClaudeConnectors(channel);
  let state = INITIAL_CONNECTORS_STATE;
  const dispatch = (event: ConnectorsEvent) => {
    state = applyConnectorsEvent(state, event);
  };
  bridge.subscribe((notice) => {
    if (notice.type === "listed") dispatch({ type: "listed", list: notice.list });
  });
  const row = (name: string): ConnectorRowView => {
    const view = claudeConnectorsView(state, { available: true, trustSupported });
    if (view.kind !== "ready") throw new Error("liste attendue");
    return view.rows.find((candidate) => candidate.name === name)!;
  };
  // Ce que fait l'interrupteur (`useClaudeConnectors.setAutoAllowed`).
  const toggle = async (name: string, trusted: boolean) => {
    dispatch({ type: "trust_started", name, trusted });
    const outcome = await bridge.trust(name, trusted);
    dispatch({ type: "trust_done", name, trusted, outcome });
  };
  return { channel, bridge, row, toggle, state: () => state };
}

describe("interrupteur : du clic à l'état de la liste (#298)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("activation : « Confirmez sur votre ordinateur », rien ne change avant l'accord, puis la liste le confirme", async () => {
    const { channel, row, toggle, state } = setup();
    channel.receive(listed([{ ...slack, autoAllowed: false }]));
    expect(row("slack").autoAllow).toMatchObject({ checked: false, stateLabel: "Désactivé" });

    const pending = toggle("slack", true);
    expect(channel.posted).toEqual([{ type: "connector.trust", name: "slack", trusted: true }]);
    expect(row("slack").awaitingConsent).toBe(true);
    expect(row("slack").autoAllow).toMatchObject({ checked: false, disabled: true });

    channel.receive({ type: "connector.trusted", name: "slack", trusted: true });
    channel.receive(listed([{ ...slack, autoAllowed: true }]));
    await pending;
    expect(row("slack").autoAllow).toMatchObject({
      checked: true,
      stateLabel: "Activé",
      disabled: false,
    });
    expect(row("slack").awaitingConsent).toBe(false);
    expect(state().notice && connectorNoticeView(state().notice!)).toEqual({
      tone: "ok",
      text: "Les agents utilisent désormais slack sans demander.",
    });
  });

  it("accord refusé sur l'ordinateur : un message clair, l'interrupteur reste éteint", async () => {
    const { channel, row, toggle, state } = setup();
    channel.receive(listed([{ ...slack, autoAllowed: false }]));
    const pending = toggle("slack", true);
    channel.receive({ type: "connector.trust_failed", name: "slack", reason: "consent_refused" });
    await pending;
    expect(row("slack").autoAllow).toMatchObject({ checked: false, disabled: false });
    expect(state().notice && connectorNoticeView(state().notice!)).toEqual({
      tone: "error",
      text: "Autorisation de slack refusée sur votre ordinateur : rien n'a été modifié.",
    });
  });

  it("chaque connectors.listed remet l'interrupteur à jour, même sans action de l'utilisateur", () => {
    const { channel, row } = setup();
    channel.receive(listed([{ ...slack, autoAllowed: true }]));
    expect(row("slack").autoAllow?.checked).toBe(true);
    channel.receive(listed([{ ...slack, autoAllowed: false }]));
    expect(row("slack").autoAllow?.checked).toBe(false);
  });

  it("version inférieure à 28 : pas d'interrupteur ; connecteur géré : désactivé avec sa raison", () => {
    const old = setup(false);
    old.channel.receive(listed([slack]));
    expect(old.row("slack").autoAllow).toBeNull();

    const current = setup();
    current.channel.receive(listed([{ ...wiki, autoAllowed: false }]));
    expect(current.row("wiki").autoAllow).toMatchObject({
      disabled: true,
      checked: false,
      reason: expect.stringContaining("organisation"),
    });
  });
});

describe("demande de permission : « Toujours autoriser ce connecteur » (#298)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const tool = "mcp__slack__post_message";
  const connectors = (autoAllowed: boolean): readonly ClaudeConnector[] => [
    { ...slack, autoAllowed },
  ];

  it("la demande n'est autorisée qu'APRÈS l'accord local", async () => {
    const channel = new FakeChannel();
    const bridge = composeClaudeConnectors(channel);
    const offer = connectorTrustOffer({ tool, connectors: connectors(false), supported: true })!;
    expect(offer.buttonLabel).toBe("Toujours autoriser ce connecteur");

    const answer = vi.fn(() => true);
    const pending = trustConnectorAndAnswer({
      offer,
      trust: trustAdapter((name, trusted) => bridge.trust(name, trusted)),
      answer,
      stillPending: () => true,
    });
    expect(channel.posted).toEqual([{ type: "connector.trust", name: "slack", trusted: true }]);
    expect(answer).not.toHaveBeenCalled();

    channel.receive({ type: "connector.trusted", name: "slack", trusted: true });
    expect(await pending).toEqual({ status: "done", announcement: offer.announcement });
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it("accord refusé : la demande n'est pas autorisée, elle reste ouverte avec un message clair", async () => {
    const channel = new FakeChannel();
    const bridge = composeClaudeConnectors(channel);
    const answer = vi.fn(() => true);
    const pending = trustConnectorAndAnswer({
      offer: connectorTrustOffer({ tool, connectors: connectors(false), supported: true })!,
      trust: trustAdapter((name, trusted) => bridge.trust(name, trusted)),
      answer,
      stillPending: () => true,
    });
    channel.receive({ type: "connector.trust_failed", name: "slack", reason: "consent_refused" });
    expect(await pending).toEqual({
      status: "failed",
      announcement:
        "Autorisation de slack refusée sur votre ordinateur : rien n'a été modifié. La demande reste ouverte.",
    });
    expect(answer).not.toHaveBeenCalled();
  });

  it("une fois le connecteur autorisé, le bouton n'est plus proposé", () => {
    expect(connectorTrustOffer({ tool, connectors: connectors(true), supported: true })).toBeNull();
  });
});

describe("fil de la tâche : « accordé automatiquement » (#298)", () => {
  it("l'appel d'un outil d'un connecteur autorisé porte la mention, pas celui d'un autre", () => {
    const link = new FakeSessionLink();
    const trusted = autoAllowedServers([{ ...slack, autoAllowed: true }, { ...wiki }]);
    const sessions = new LiveSessions(
      link,
      new FakeClock(1_000),
      () => false,
      (tool) => [...trusted].some((server) => tool.startsWith(`mcp__${server}__`)),
    );
    sessions.start();
    for (const [id, tool] of [
      ["u1", "mcp__slack__post_message"],
      ["u2", "mcp__wiki__read"],
    ] as const) {
      link.emit({ type: "tool", agentId: "a1", taskId: "t1", toolUseId: id, tool, input: {} });
    }
    const lines = (sessions.getState().journals["a1"]?.entries ?? []).map(journalLine);
    expect(lines.map((line) => line.note)).toEqual(["Accordé automatiquement", undefined]);
  });
});
