import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_CLAUDE_DESKTOP_CONNECTORS } from "@open-space/shared/domain";
import type { ConnectorsNotice } from "../application/claude-connectors-bridge";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";
import { BridgeClaudeConnectors, toConnectorsNotice } from "./bridge-claude-connectors";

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

const youtube = {
  entryId: "AbC_123-xyz",
  sourceName: "YouTube",
  secretCount: 2,
  transport: "stdio",
  program: "youtube-mcp.exe",
  importable: true,
  name: "youtube",
} as const;

const remote = {
  entryId: "remote-1",
  sourceName: "Slack",
  secretCount: 0,
  transport: "http",
  url: "https://mcp.slack.com/mcp",
  importable: false,
  refusal: "already_in_claude_code",
  name: "slack",
} as const;

const discovered = (over: Record<string, unknown> = {}): ChannelMessage => ({
  type: "connectors.claude_desktop_discovered",
  state: "ok",
  entries: [youtube, remote],
  truncated: false,
  ...over,
});

const notice = (message: ChannelMessage): ConnectorsNotice | null => toConnectorsNotice(message);

describe("connectors.claude_desktop_discovered : revalidation (#359)", () => {
  it("un état ok : les entrées valides, recopiées champ par champ", () => {
    expect(notice(discovered())).toEqual({
      type: "claude_desktop_discovered",
      discovery: { state: "ok", entries: [youtube, remote], truncated: false },
    });
  });

  it("une propriété inconnue (ou un secret) n'est jamais recopié", () => {
    const result = notice(
      discovered({ entries: [{ ...youtube, env: { KEY: "valeur-secrete" }, args: ["--x"] }] }),
    );
    expect(JSON.stringify(result)).not.toContain("valeur-secrete");
    expect(JSON.stringify(result)).not.toContain("--x");
  });

  it.each(["absent", "unreadable", "invalid", "too_large", "unsupported_platform"])(
    "l'état %s : sans entrée, même si le bridge en joint",
    (state) => {
      expect(
        notice({ type: "connectors.claude_desktop_discovered", state, entries: [youtube] }),
      ).toEqual({ type: "claude_desktop_discovered", discovery: { state } });
    },
  );

  it("un état hors liste, ou absent, ignore l'événement", () => {
    expect(notice({ type: "connectors.claude_desktop_discovered", state: "weird" })).toBeNull();
    expect(notice({ type: "connectors.claude_desktop_discovered" })).toBeNull();
  });

  it("ok sans tableau d'entrées ou sans booléen truncated : ignoré", () => {
    expect(notice(discovered({ entries: "x" }))).toBeNull();
    expect(notice(discovered({ truncated: "non" }))).toBeNull();
  });

  const dropped: [string, unknown][] = [
    ["identifiant hors forme", { ...youtube, entryId: "a b" }],
    ["identifiant trop long", { ...youtube, entryId: "a".repeat(65) }],
    ["nom d'origine vide", { ...youtube, sourceName: "" }],
    ["nom d'origine à caractère de contrôle", { ...youtube, sourceName: "a\u0007b" }],
    ["nom d'origine à caractère de direction", { ...youtube, sourceName: "a\u202eb" }],
    ["secrets négatifs", { ...youtube, secretCount: -1 }],
    ["secrets au-delà du plafond", { ...youtube, secretCount: 100 }],
    ["secrets non entiers", { ...youtube, secretCount: 1.5 }],
    ["transport inconnu", { ...youtube, transport: "ftp" }],
    ["importable sans nom", { ...youtube, name: undefined }],
    ["nom invalide", { ...youtube, name: " youtube " }],
    ["refusée sans motif", { ...remote, refusal: undefined }],
    ["motif inconnu", { ...remote, refusal: "bizarre" }],
    ["nom proposé invalide sur une entrée refusée", { ...remote, name: "a\u0000b" }],
    ["transport other importable", { ...youtube, transport: "other" }],
    ["transport other avec un autre motif", { ...remote, transport: "other" }],
    ["importable non booléen", { ...youtube, importable: "oui" }],
    ["pas un objet", "youtube"],
  ];
  it.each(dropped)("entrée incohérente ignorée, liste marquée incomplète : %s", (_label, entry) => {
    const result = notice(discovered({ entries: [entry, remote] }));
    expect(result).toEqual({
      type: "claude_desktop_discovered",
      discovery: { state: "ok", entries: [remote], truncated: true },
    });
  });

  it("transport other refusé pour transport non pris en charge : gardé", () => {
    const other = {
      entryId: "o1",
      sourceName: "Exotique",
      secretCount: 0,
      transport: "other",
      importable: false,
      refusal: "unsupported_transport",
    };
    expect(notice(discovered({ entries: [other] }))).toEqual({
      type: "claude_desktop_discovered",
      discovery: { state: "ok", entries: [other], truncated: false },
    });
  });

  it("un programme ou une adresse hors bornes est omis, pas l'entrée", () => {
    const result = notice(
      discovered({ entries: [{ ...youtube, program: "x".repeat(101) }] }),
    ) as Extract<ConnectorsNotice, { type: "claude_desktop_discovered" }>;
    const { discovery } = result;
    expect(discovery.state === "ok" && discovery.entries[0]).toMatchObject({
      entryId: youtube.entryId,
    });
    expect(discovery.state === "ok" && discovery.entries[0]).not.toHaveProperty("program");
  });

  it("identifiants en double : seule la première entrée reste", () => {
    const result = notice(
      discovered({ entries: [youtube, { ...remote, entryId: youtube.entryId }] }),
    );
    expect(result).toEqual({
      type: "claude_desktop_discovered",
      discovery: { state: "ok", entries: [youtube], truncated: true },
    });
  });

  it("au plus MAX_CLAUDE_DESKTOP_CONNECTORS entrées, le reste marque l'incomplet", () => {
    const many = Array.from({ length: MAX_CLAUDE_DESKTOP_CONNECTORS + 5 }, (_, i) => ({
      ...youtube,
      entryId: `e${i}`,
      name: `n${i}`,
    }));
    const result = notice(discovered({ entries: many })) as Extract<
      ConnectorsNotice,
      { type: "claude_desktop_discovered" }
    >;
    expect(result.discovery.state === "ok" && result.discovery.entries).toHaveLength(
      MAX_CLAUDE_DESKTOP_CONNECTORS,
    );
    expect(result.discovery.state === "ok" && result.discovery.truncated).toBe(true);
  });

  it("truncated annoncé par le bridge est conservé", () => {
    expect(notice(discovered({ truncated: true }))).toMatchObject({
      discovery: { truncated: true },
    });
  });
});

describe("BridgeClaudeConnectors : import depuis Claude Desktop (#359)", () => {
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

  it("discoverClaudeDesktop : connectors.discover_claude_desktop, sans champ ; false si rien n'est parti", () => {
    expect(bridge.discoverClaudeDesktop()).toBe(true);
    expect(channel.posted).toEqual([{ type: "connectors.discover_claude_desktop" }]);
    channel.open = false;
    expect(bridge.discoverClaudeDesktop()).toBe(false);
  });

  it("la découverte arrive à l'abonné ; une relecture rejouée est ignorée", () => {
    const seen: ConnectorsNotice[] = [];
    bridge.subscribe((n) => seen.push(n));
    channel.receive(discovered(), true);
    expect(seen).toEqual([]);
    channel.receive(discovered());
    expect(seen).toEqual([
      {
        type: "claude_desktop_discovered",
        discovery: { state: "ok", entries: [youtube, remote], truncated: false },
      },
    ]);
  });

  it("importFromClaudeDesktop : connector.import avec requestId et entryId, résolu par connector.imported", async () => {
    const outcome = bridge.importFromClaudeDesktop("AbC_123-xyz");
    expect(channel.posted).toEqual([
      { type: "connector.import", requestId: "req-1", entryId: "AbC_123-xyz" },
    ]);
    channel.receive({ type: "connector.imported", requestId: "req-1", name: "youtube" });
    await expect(outcome).resolves.toEqual({ ok: true, name: "youtube" });
    expect(channel.listenerCount).toBe(0);
  });

  it("une réponse d'une autre demande est ignorée", async () => {
    const outcome = bridge.importFromClaudeDesktop("e1");
    channel.receive({ type: "connector.imported", requestId: "autre", name: "x" });
    expect(channel.listenerCount).toBe(1);
    channel.receive({ type: "connector.import_failed", requestId: "req-1", reason: "declined" });
    await expect(outcome).resolves.toEqual({ ok: false, reason: "declined" });
  });

  it.each([
    "unknown_entry",
    "changed",
    "not_importable",
    "program_not_found",
    "already_exists",
    "declined",
    "no_local_approval",
    "binary_not_found",
    "timeout",
    "failed",
  ])("la raison %s est transmise telle quelle", async (reason) => {
    const outcome = bridge.importFromClaudeDesktop("e1");
    channel.receive({ type: "connector.import_failed", requestId: "req-1", reason });
    await expect(outcome).resolves.toEqual({ ok: false, reason });
  });

  it("une raison hors liste est lue « failed »", async () => {
    const outcome = bridge.importFromClaudeDesktop("e1");
    channel.receive({ type: "connector.import_failed", requestId: "req-1", reason: "<script>" });
    await expect(outcome).resolves.toEqual({ ok: false, reason: "failed" });
  });

  it("connector.imported au nom invalide : ignoré ; la demande attend jusqu'au délai", async () => {
    const outcome = bridge.importFromClaudeDesktop("e1");
    channel.receive({ type: "connector.imported", requestId: "req-1", name: " " });
    await vi.advanceTimersByTimeAsync(180_000);
    await expect(outcome).resolves.toEqual({ ok: false, reason: "no_answer" });
  });

  it("rien n'est parti : not_linked ; lien perdu : not_linked ; erreur du bridge : failed", async () => {
    channel.open = false;
    await expect(bridge.importFromClaudeDesktop("e1")).resolves.toEqual({
      ok: false,
      reason: "not_linked",
    });
    channel.open = true;
    const lost = bridge.importFromClaudeDesktop("e1");
    channel.unlink();
    await expect(lost).resolves.toEqual({ ok: false, reason: "not_linked" });
    const refused = bridge.importFromClaudeDesktop("e1");
    channel.receive({ type: "error", requestId: "req-3", message: "nope" });
    await expect(refused).resolves.toEqual({ ok: false, reason: "failed" });
  });
});
