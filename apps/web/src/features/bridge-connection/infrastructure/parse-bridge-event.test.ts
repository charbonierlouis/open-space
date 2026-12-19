import { describe, expect, it } from "vitest";
import { parseBridgeEvent } from "./parse-bridge-event";

describe("parseBridgeEvent", () => {
  it("accepte un événement connu", () => {
    expect(parseBridgeEvent('{"type":"bridge.heartbeat","timestamp":1}')).toEqual({
      type: "bridge.heartbeat",
      timestamp: 1,
    });
  });

  it.each(["{cassé", "null", "42", '"x"', '{"type":"inconnu"}', "{}", '{"type":3}'])(
    "rejette %s",
    (raw) => {
      expect(parseBridgeEvent(raw)).toBeNull();
    },
  );

  it("rejette une donnée non textuelle", () => {
    expect(parseBridgeEvent(new ArrayBuffer(2))).toBeNull();
    expect(parseBridgeEvent(undefined)).toBeNull();
  });

  it("rejette une commande de l'app (mauvais sens)", () => {
    expect(parseBridgeEvent('{"type":"app.hello"}')).toBeNull();
  });

  it.each(["tool.status", "tools.checked"])(
    "accepte les événements de liaison des outils (#117) : %s",
    (type) => {
      expect(parseBridgeEvent(JSON.stringify({ type }))).toMatchObject({ type });
    },
  );

  it.each(["tool.link", "tools.check"])("rejette la commande %s (mauvais sens)", (type) => {
    expect(parseBridgeEvent(JSON.stringify({ type }))).toBeNull();
  });
});

describe("choix du modèle (#125)", () => {
  it("accepte l'événement models.checked", () => {
    expect(
      parseBridgeEvent(JSON.stringify({ type: "models.checked", models: { status: "unknown" } })),
    ).toMatchObject({ type: "models.checked" });
  });

  it("rejette la commande models.check (mauvais sens)", () => {
    expect(parseBridgeEvent(JSON.stringify({ type: "models.check" }))).toBeNull();
  });
});

describe("connexion de Claude lancée depuis le site (#216)", () => {
  it("accepte claude.login_started et claude.login_failed, rejette claude.login (mauvais sens)", () => {
    expect(parseBridgeEvent(JSON.stringify({ type: "claude.login_started" }))).toMatchObject({
      type: "claude.login_started",
    });
    expect(
      parseBridgeEvent(JSON.stringify({ type: "claude.login_failed", reason: "no_terminal" })),
    ).toMatchObject({ type: "claude.login_failed", reason: "no_terminal" });
    expect(parseBridgeEvent(JSON.stringify({ type: "claude.login" }))).toBeNull();
  });
});

describe("connexion de Claude (#163)", () => {
  it("accepte claude.checked et rejette claude.check (mauvais sens)", () => {
    expect(
      parseBridgeEvent(JSON.stringify({ type: "claude.checked", signIn: "signed_out" })),
    ).toMatchObject({ type: "claude.checked" });
    expect(parseBridgeEvent(JSON.stringify({ type: "claude.check" }))).toBeNull();
  });
});
