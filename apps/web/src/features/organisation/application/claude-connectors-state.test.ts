import { describe, expect, it } from "vitest";
import {
  INITIAL_CONNECTORS_STATE,
  applyConnectorsEvent,
  type ConnectorsEvent,
  type ConnectorsState,
} from "./claude-connectors-state";

const slack = {
  name: "slack",
  scope: "user",
  removable: true,
  transport: "http",
  url: "https://mcp.slack.com/mcp",
  status: "connected",
} as const;
const list = { state: "ok", connectors: [slack], truncated: false } as const;

const run = (
  events: readonly ConnectorsEvent[],
  from: ConnectorsState = INITIAL_CONNECTORS_STATE,
) => events.reduce(applyConnectorsEvent, from);

describe("état des connecteurs de Claude Code", () => {
  it("au départ : aucune liste, rien en cours, aucune annonce", () => {
    expect(INITIAL_CONNECTORS_STATE).toEqual({
      list: null,
      refreshing: false,
      working: [],
      adding: false,
      trusting: {},
      notice: null,
    });
  });

  it("une demande de liste passe en actualisation jusqu'à la réponse", () => {
    const asked = run([{ type: "list_requested" }]);
    expect(asked.refreshing).toBe(true);
    const answered = applyConnectorsEvent(asked, { type: "listed", list });
    expect(answered).toMatchObject({ refreshing: false, list });
  });

  it("une liste reçue remplace la précédente, même sans demande (diffusion du bridge)", () => {
    const state = run([
      { type: "listed", list },
      { type: "listed", list: { state: "unavailable" } },
    ]);
    expect(state.list).toEqual({ state: "unavailable" });
  });

  it("la perte du lien vide la liste et annonce que l'ordinateur n'est plus relié", () => {
    const state = run([
      { type: "listed", list },
      { type: "login_requested", name: "slack" },
      { type: "unlinked" },
    ]);
    expect(state).toEqual({
      list: null,
      refreshing: false,
      working: [],
      adding: false,
      trusting: {},
      notice: { kind: "unlinked" },
    });
  });

  it("ajout : en cours puis annoncé, ou refusé avec sa raison", () => {
    const started = run([{ type: "add_started" }]);
    expect(started.adding).toBe(true);
    expect(
      applyConnectorsEvent(started, { type: "add_done", outcome: { ok: true, name: "docs" } }),
    ).toMatchObject({
      adding: false,
      notice: { kind: "added", name: "docs" },
    });
    expect(
      applyConnectorsEvent(started, {
        type: "add_done",
        outcome: { ok: false, reason: "declined" },
      }),
    ).toMatchObject({ adding: false, notice: { kind: "add_failed", reason: "declined" } });
  });

  it("retrait : le connecteur est « en cours » jusqu'à la réponse", () => {
    const started = run([{ type: "remove_started", name: "slack" }]);
    expect(started.working).toEqual(["slack"]);
    expect(
      applyConnectorsEvent(started, {
        type: "remove_done",
        name: "slack",
        outcome: { ok: true, name: "slack" },
      }),
    ).toMatchObject({ working: [], notice: { kind: "removed", name: "slack" } });
    expect(
      applyConnectorsEvent(started, {
        type: "remove_done",
        name: "slack",
        outcome: { ok: false, reason: "no_local_approval" },
      }),
    ).toMatchObject({
      working: [],
      notice: { kind: "remove_failed", name: "slack", reason: "no_local_approval" },
    });
  });

  it("connexion : demandée, puis ouverte dans un terminal ou refusée", () => {
    const asked = run([{ type: "login_requested", name: "slack" }]);
    expect(asked.working).toEqual(["slack"]);
    expect(applyConnectorsEvent(asked, { type: "login_started", name: "slack" })).toMatchObject({
      working: [],
      notice: { kind: "login_started", name: "slack" },
    });
    expect(
      applyConnectorsEvent(asked, { type: "login_failed", name: "slack", reason: "no_terminal" }),
    ).toMatchObject({
      working: [],
      notice: { kind: "login_failed", name: "slack", reason: "no_terminal" },
    });
    expect(applyConnectorsEvent(asked, { type: "login_not_sent", name: "slack" })).toMatchObject({
      working: [],
      notice: { kind: "unlinked" },
    });
  });

  it("deux connecteurs peuvent être en cours en même temps, sans doublon", () => {
    const state = run([
      { type: "login_requested", name: "slack" },
      { type: "login_requested", name: "slack" },
      { type: "remove_started", name: "docs" },
    ]);
    expect(state.working).toEqual(["slack", "docs"]);
  });

  it("une annonce ancienne est remplacée par la suivante", () => {
    const state = run([
      { type: "add_started" },
      { type: "add_done", outcome: { ok: true, name: "docs" } },
      { type: "remove_started", name: "docs" },
      { type: "remove_done", name: "docs", outcome: { ok: true, name: "docs" } },
    ]);
    expect(state.notice).toEqual({ kind: "removed", name: "docs" });
  });

  it("l'annonce se referme", () => {
    const state = run([
      { type: "add_started" },
      { type: "add_done", outcome: { ok: true, name: "docs" } },
      { type: "notice_dismissed" },
    ]);
    expect(state.notice).toBeNull();
  });

  it("ne modifie jamais l'état reçu", () => {
    const before = run([{ type: "listed", list }]);
    const snapshot = JSON.stringify(before);
    applyConnectorsEvent(before, { type: "remove_started", name: "slack" });
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

describe("autorisation automatique d'un connecteur (#298)", () => {
  it("une demande en cours est suivie par nom, avec son sens, et rien n'est annoncé", () => {
    const state = run([{ type: "trust_started", name: "slack", trusted: true }]);
    expect(state.trusting).toEqual({ slack: true });
    expect(state.notice).toBeNull();
  });

  it("réussie : la demande se termine et le résultat est annoncé, la liste n'est pas touchée", () => {
    const base = run([
      { type: "listed", list },
      { type: "trust_started", name: "slack", trusted: true },
    ]);
    const done = applyConnectorsEvent(base, {
      type: "trust_done",
      name: "slack",
      trusted: true,
      outcome: { ok: true, name: "slack", trusted: true },
    });
    expect(done.trusting).toEqual({});
    expect(done.notice).toEqual({ kind: "trusted", name: "slack", trusted: true });
    expect(done.list).toEqual(list);
  });

  it("refusée : rien ne change, la raison est annoncée", () => {
    const state = run([
      { type: "trust_started", name: "slack", trusted: true },
      {
        type: "trust_done",
        name: "slack",
        trusted: true,
        outcome: { ok: false, reason: "consent_refused" },
      },
    ]);
    expect(state.trusting).toEqual({});
    expect(state.notice).toEqual({
      kind: "trust_failed",
      name: "slack",
      trusted: true,
      reason: "consent_refused",
    });
  });

  it("la perte du lien efface les demandes en cours", () => {
    const state = run([
      { type: "trust_started", name: "slack", trusted: true },
      { type: "unlinked" },
    ]);
    expect(state.trusting).toEqual({});
  });
});
