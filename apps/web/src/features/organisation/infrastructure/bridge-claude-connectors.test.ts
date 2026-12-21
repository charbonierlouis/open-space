import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";
import {
  ANSWER_TIMEOUT_MS,
  BridgeClaudeConnectors,
  toConnectorsNotice,
} from "./bridge-claude-connectors";
import {
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MAX_TOOL_URL_LENGTH,
} from "@open-space/shared/domain";
import type { ConnectorsNotice } from "../application/claude-connectors-bridge";

type Signal =
  { type: "message"; message: ChannelMessage; replayed?: boolean } | { type: "unlinked" };

/** Double du lien vers le bridge : enregistre ce qui part, rejoue ce que le bridge « répond ». */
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
  receive(message: ChannelMessage, replayed = false): void {
    for (const l of this.listeners) l({ type: "message", message, ...(replayed && { replayed }) });
  }
  unlink(): void {
    for (const l of this.listeners) l({ type: "unlinked" });
  }
  get listenerCount(): number {
    return this.listeners.size;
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

describe("BridgeClaudeConnectors : envoi", () => {
  let channel: FakeChannel;
  let bridge: BridgeClaudeConnectors;
  let ids: number;

  beforeEach(() => {
    vi.useFakeTimers();
    channel = new FakeChannel();
    ids = 0;
    bridge = new BridgeClaudeConnectors(channel, { newRequestId: () => `req-${++ids}` });
  });
  afterEach(() => vi.useRealTimers());

  it("list : connectors.list, avec refresh seulement quand il est demandé", () => {
    expect(bridge.list()).toBe(true);
    expect(bridge.list(true)).toBe(true);
    expect(channel.posted).toEqual([
      { type: "connectors.list" },
      { type: "connectors.list", refresh: true },
    ]);
  });

  it("list et login rendent false quand rien n'est parti", () => {
    channel.open = false;
    expect(bridge.list()).toBe(false);
    expect(bridge.login("slack")).toBe(false);
  });

  it("login : connector.login avec le nom", () => {
    expect(bridge.login("slack")).toBe(true);
    expect(channel.posted).toEqual([{ type: "connector.login", name: "slack" }]);
  });

  it("add : connector.add avec l'identifiant de demande et le brouillon recopié champ par champ", () => {
    const draft = { name: "docs", transport: "http", url: "https://docs.example.com/mcp" } as const;
    void bridge.add({ ...draft, token: "ghp_secret" } as never);
    expect(channel.posted).toEqual([
      { type: "connector.add", requestId: "req-1", connector: draft },
    ]);
    void bridge.add({ name: "local", transport: "stdio", command: "npx serveur" });
    expect(channel.posted[1]).toEqual({
      type: "connector.add",
      requestId: "req-2",
      connector: { name: "local", transport: "stdio", command: "npx serveur" },
    });
  });

  it("add : rend not_linked quand rien n'est parti, sans écoute restante", async () => {
    channel.open = false;
    expect(
      await bridge.add({ name: "docs", transport: "http", url: "https://x.example.com" }),
    ).toEqual({
      ok: false,
      reason: "not_linked",
    });
    expect(channel.listenerCount).toBe(0);
  });

  it("add : connector.added portant le même identifiant", async () => {
    const outcome = bridge.add({ name: "docs", transport: "http", url: "https://x.example.com" });
    channel.receive({ type: "connector.added", requestId: "autre", name: "autre" });
    channel.receive({ type: "connector.added", requestId: "req-1", name: "docs" });
    expect(await outcome).toEqual({ ok: true, name: "docs" });
    expect(channel.listenerCount).toBe(0);
  });

  it("add : connector.add_failed rend sa raison ; une raison inconnue devient failed", async () => {
    const declined = bridge.add({ name: "a", transport: "http", url: "https://x.example.com" });
    channel.receive({ type: "connector.add_failed", requestId: "req-1", reason: "declined" });
    expect(await declined).toEqual({ ok: false, reason: "declined" });
    const odd = bridge.add({ name: "b", transport: "http", url: "https://x.example.com" });
    channel.receive({ type: "connector.add_failed", requestId: "req-2", reason: "<script>" });
    expect(await odd).toEqual({ ok: false, reason: "failed" });
  });

  it("add : une réponse rejouée est ignorée ; une erreur du bridge rend failed", async () => {
    const outcome = bridge.add({ name: "a", transport: "http", url: "https://x.example.com" });
    channel.receive({ type: "connector.added", requestId: "req-1", name: "a" }, true);
    channel.receive({ type: "error", requestId: "req-1", message: "texte du bridge" });
    expect(await outcome).toEqual({ ok: false, reason: "failed" });
  });

  it("add : le lien perdu rend not_linked", async () => {
    const outcome = bridge.add({ name: "a", transport: "http", url: "https://x.example.com" });
    channel.unlink();
    expect(await outcome).toEqual({ ok: false, reason: "not_linked" });
  });

  it("add : sans réponse dans le délai, rend no_answer et retire son écoute", async () => {
    const outcome = bridge.add({ name: "a", transport: "http", url: "https://x.example.com" });
    vi.advanceTimersByTime(ANSWER_TIMEOUT_MS);
    expect(await outcome).toEqual({ ok: false, reason: "no_answer" });
    expect(channel.listenerCount).toBe(0);
  });

  it("remove : connector.remove puis connector.removed", async () => {
    const outcome = bridge.remove("slack");
    expect(channel.posted).toEqual([
      { type: "connector.remove", requestId: "req-1", name: "slack" },
    ]);
    channel.receive({ type: "connector.removed", requestId: "req-1", name: "slack" });
    expect(await outcome).toEqual({ ok: true, name: "slack" });
  });

  it("remove : connector.remove_failed rend sa raison", async () => {
    const outcome = bridge.remove("slack");
    channel.receive({
      type: "connector.remove_failed",
      requestId: "req-1",
      reason: "not_removable",
    });
    expect(await outcome).toEqual({ ok: false, reason: "not_removable" });
  });
});

describe("BridgeClaudeConnectors : abonnement", () => {
  it("transmet la liste, la connexion lancée ou échouée, et la perte du lien", () => {
    const channel = new FakeChannel();
    const notices: ConnectorsNotice[] = [];
    const stop = new BridgeClaudeConnectors(channel).subscribe((notice) => notices.push(notice));
    channel.receive({
      type: "connectors.listed",
      state: "ok",
      connectors: [slack],
      truncated: false,
    });
    channel.receive({ type: "connector.login_started", name: "slack" });
    channel.receive({ type: "connector.login_failed", name: "slack", reason: "no_terminal" });
    channel.unlink();
    expect(notices).toEqual([
      { type: "listed", list: { state: "ok", connectors: [slack], truncated: false } },
      { type: "login_started", name: "slack" },
      { type: "login_failed", name: "slack", reason: "no_terminal" },
      { type: "unlinked" },
    ]);
    stop();
    expect(channel.listenerCount).toBe(0);
  });

  it("ignore un message rejoué (une liste ancienne n'est jamais fraîche)", () => {
    const channel = new FakeChannel();
    const notices: ConnectorsNotice[] = [];
    new BridgeClaudeConnectors(channel).subscribe((notice) => notices.push(notice));
    channel.receive({ type: "connectors.listed", state: "unavailable" }, true);
    expect(notices).toEqual([]);
  });
});

describe("toConnectorsNotice : valeurs non fiables", () => {
  it("accepte l'état indisponible", () => {
    expect(toConnectorsNotice({ type: "connectors.listed", state: "unavailable" })).toEqual({
      type: "listed",
      list: { state: "unavailable" },
    });
  });

  it("recopie chaque connecteur champ par champ, sans champ en trop", () => {
    const notice = toConnectorsNotice({
      type: "connectors.listed",
      state: "ok",
      truncated: false,
      connectors: [{ ...slack, token: "ghp_x", env: { A: "b" } }],
    });
    expect(notice).toEqual({
      type: "listed",
      list: { state: "ok", connectors: [slack], truncated: false },
    });
    expect(JSON.stringify(notice)).not.toMatch(/ghp_x/);
  });

  it("borne l'adresse et le programme : trop long ou avec caractère de contrôle, le champ est omis (#290)", () => {
    const listed = (connector: Record<string, unknown>) =>
      toConnectorsNotice({
        type: "connectors.listed",
        state: "ok",
        truncated: false,
        connectors: [connector],
      }) as unknown as { list: { connectors: Record<string, unknown>[] } };
    const first = (connector: Record<string, unknown>) => listed(connector).list.connectors[0]!;
    expect(
      first({ ...slack, url: "https://a.example/" + "x".repeat(MAX_TOOL_URL_LENGTH) }),
    ).not.toHaveProperty("url");
    expect(first({ ...slack, url: "https://a.example/\u0007x" })).not.toHaveProperty("url");
    expect(first({ ...slack, url: "https://a.example/\u202ex" })).not.toHaveProperty("url");
    const local = { ...slack, name: "loc", transport: "stdio", url: undefined };
    expect(
      first({ ...local, program: "p".repeat(MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH + 1) }),
    ).not.toHaveProperty("program");
    expect(first({ ...local, program: "ex\u0000e" })).not.toHaveProperty("program");
    expect(first({ ...local, program: "npx" })).toHaveProperty("program", "npx");
    expect(first({ ...slack, url: "https://a.example/ok" })).toHaveProperty(
      "url",
      "https://a.example/ok",
    );
  });

  it("écarte un connecteur mal formé et marque la liste tronquée", () => {
    const notice = toConnectorsNotice({
      type: "connectors.listed",
      state: "ok",
      truncated: false,
      connectors: [
        slack,
        { ...slack, name: "" },
        { ...slack, name: "rogue", scope: "root" },
        { ...slack, name: "removable", scope: "managed", removable: true },
        { ...slack, name: "bad-status", status: "ok" },
        { ...slack, name: "dup\u202e" },
        slack,
      ],
    });
    expect(notice).toEqual({
      type: "listed",
      list: { state: "ok", connectors: [slack], truncated: true },
    });
  });

  it("refuse une liste sans tableau, sans état connu ou sans drapeau", () => {
    expect(toConnectorsNotice({ type: "connectors.listed", state: "ok" })).toBeNull();
    expect(
      toConnectorsNotice({
        type: "connectors.listed",
        state: "ok",
        truncated: "non",
        connectors: [],
      }),
    ).toBeNull();
    expect(toConnectorsNotice({ type: "connectors.listed", state: "autre" })).toBeNull();
  });

  it("une raison de connexion inconnue devient failed ; un nom invalide fait ignorer le message", () => {
    expect(
      toConnectorsNotice({ type: "connector.login_failed", name: "slack", reason: "boom" }),
    ).toEqual({ type: "login_failed", name: "slack", reason: "failed" });
    expect(toConnectorsNotice({ type: "connector.login_started", name: "" })).toBeNull();
    expect(toConnectorsNotice({ type: "connector.login_started", name: "a\u0007b" })).toBeNull();
  });
});

describe("BridgeClaudeConnectors : autorisation automatique (#298)", () => {
  let channel: FakeChannel;
  let bridge: BridgeClaudeConnectors;

  beforeEach(() => {
    vi.useFakeTimers();
    channel = new FakeChannel();
    bridge = new BridgeClaudeConnectors(channel);
  });
  afterEach(() => vi.useRealTimers());

  it("trust : envoie connector.trust avec le nom et l'état voulu, puis rend connector.trusted", async () => {
    const outcome = bridge.trust("slack", true);
    expect(channel.posted).toEqual([{ type: "connector.trust", name: "slack", trusted: true }]);
    channel.receive({ type: "connector.trusted", name: "slack", trusted: true });
    expect(await outcome).toEqual({ ok: true, name: "slack", trusted: true });
    expect(channel.listenerCount).toBe(0);
  });

  it("trust : une réponse concernant un autre connecteur ou rejouée est ignorée", async () => {
    const outcome = bridge.trust("slack", true);
    channel.receive({ type: "connector.trusted", name: "notion", trusted: true });
    channel.receive({ type: "connector.trusted", name: "slack", trusted: true }, true);
    expect(channel.listenerCount).toBe(1);
    channel.receive({ type: "connector.trust_failed", name: "slack", reason: "consent_refused" });
    expect(await outcome).toEqual({ ok: false, reason: "consent_refused" });
  });

  it("trust : une raison inconnue devient failed", async () => {
    const outcome = bridge.trust("slack", true);
    channel.receive({ type: "connector.trust_failed", name: "slack", reason: "boom" });
    expect(await outcome).toEqual({ ok: false, reason: "failed" });
  });

  it("trust : not_linked quand rien n'est parti, no_answer sans réponse dans le délai", async () => {
    channel.open = false;
    expect(await bridge.trust("slack", true)).toEqual({ ok: false, reason: "not_linked" });
    channel.open = true;
    const outcome = bridge.trust("slack", true);
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS);
    expect(await outcome).toEqual({ ok: false, reason: "no_answer" });
    expect(channel.listenerCount).toBe(0);
  });

  it("la liste garde autoAllowed (booléen seul), jamais vrai pour un connecteur géré", () => {
    const notice = toConnectorsNotice({
      type: "connectors.listed",
      state: "ok",
      truncated: false,
      connectors: [
        { ...slack, autoAllowed: true },
        { ...slack, name: "notion", autoAllowed: "oui" },
        {
          name: "corp",
          scope: "managed",
          removable: false,
          transport: "http",
          url: "https://corp.example/mcp",
          status: "connected",
          autoAllowed: true,
        },
      ],
    });
    expect(notice).toMatchObject({ type: "listed", list: { state: "ok" } });
    const connectors =
      notice?.type === "listed" && notice.list.state === "ok" ? notice.list.connectors : [];
    expect(connectors.map((c) => c.autoAllowed)).toEqual([true, undefined, false]);
  });
});
