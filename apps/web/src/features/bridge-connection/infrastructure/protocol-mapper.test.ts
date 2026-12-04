import {
  BRIDGE_CLOSE_CODES,
  PROTOCOL_VERSION,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { FATAL_CLOSE_CODES } from "../domain/connection-state";
import { MAX_TOKEN_BYTES } from "../domain/pairing";
import { toAppCommand, toConnectionSignal } from "./protocol-mapper";

describe("toAppCommand", () => {
  it("traduit Authenticate en app.hello avec la version du protocole", () => {
    expect(toAppCommand({ type: "Authenticate", token: "tok" })).toEqual({
      type: "app.hello",
      protocolVersion: PROTOCOL_VERSION,
      token: "tok",
    });
  });
});

describe("toAppCommand (Pair)", () => {
  it("traduit Pair en app.pair avec la version du protocole", () => {
    expect(toAppCommand({ type: "Pair", code: "K7M4QX" })).toEqual({
      type: "app.pair",
      protocolVersion: PROTOCOL_VERSION,
      code: "K7M4QX",
    });
  });
});

describe("toAppCommand (Forward)", () => {
  it("transmet le message tel quel", () => {
    const message = { type: "permission.response", requestId: "r1", allow: true };
    expect(toAppCommand({ type: "Forward", message })).toEqual(message);
  });

  it("transmet tool.link et tools.check (#117) tels quels, sans les interpréter", () => {
    const ref = { kind: "browser", id: "browser", name: "Navigateur" };
    const link = { type: "tool.link", tool: ref };
    const check = { type: "tools.check", tools: [ref] };
    expect(toAppCommand({ type: "Forward", message: link })).toEqual(link);
    expect(toAppCommand({ type: "Forward", message: check })).toEqual(check);
  });

  it("transmet models.check (#125) tel quel et laisse models.checked aux autres contextes", () => {
    const check = { type: "models.check" };
    expect(toAppCommand({ type: "Forward", message: check })).toEqual(check);
    expect(
      toConnectionSignal({
        type: "models.checked",
        models: { status: "unknown" },
      } as unknown as Parameters<typeof toConnectionSignal>[0]),
    ).toBeNull();
  });

  it("laisse passer tool.status, tools.checked et task.started aux autres contextes", () => {
    for (const type of ["tool.status", "tools.checked", "task.started"] as const) {
      expect(
        toConnectionSignal({ type } as unknown as Parameters<typeof toConnectionSignal>[0]),
      ).toBeNull();
    }
  });
});

describe("toConnectionSignal", () => {
  it("bridge.hello -> hello", () => {
    const event: BridgeEvent = {
      type: "bridge.hello",
      protocolVersion: PROTOCOL_VERSION,
      bridgeVersion: "1.2.3",
    };
    expect(toConnectionSignal(event)).toEqual({
      type: "hello",
      protocolVersion: PROTOCOL_VERSION,
      bridgeVersion: "1.2.3",
    });
  });

  it("bridge.rejected -> rejected", () => {
    expect(
      toConnectionSignal({ type: "bridge.rejected", reason: "invalid_token", protocolVersion: 3 }),
    ).toEqual({ type: "rejected", reason: "invalid_token", protocolVersion: 3 });
  });

  it("bridge.heartbeat -> heartbeat", () => {
    expect(toConnectionSignal({ type: "bridge.heartbeat", timestamp: 1 })).toEqual({
      type: "heartbeat",
    });
  });

  it("bridge.paired -> paired", () => {
    expect(toConnectionSignal({ type: "bridge.paired", token: "tok" })).toEqual({
      type: "paired",
      token: "tok",
    });
  });

  it.each([
    ["vide", ""],
    ["absent", undefined],
    ["non textuel", 42],
    ["trop long", "a".repeat(MAX_TOKEN_BYTES)],
  ])("bridge.paired au token invalide (%s) est ignoré", (_name, token) => {
    expect(
      toConnectionSignal({ type: "bridge.paired", token } as unknown as BridgeEvent),
    ).toBeNull();
  });

  it("les autres événements ne sont pas des signaux de connexion", () => {
    expect(
      toConnectionSignal({ type: "agent.status", agentId: "a", activity: "idle" } as BridgeEvent),
    ).toBeNull();
  });
});

describe("codes de fermeture fatals du domaine", () => {
  /** Refus que l'utilisateur doit corriger : pas de reconnexion automatique (voir protocol.ts). */
  const FATAL_REASONS = ["invalid_token", "protocol_mismatch", "invalid_code", "too_many_attempts"];

  it("couvrent exactement les refus fatals de BRIDGE_CLOSE_CODES, avec les mêmes codes", () => {
    const fatal = Object.entries(BRIDGE_CLOSE_CODES).filter(([reason]) =>
      FATAL_REASONS.includes(reason),
    );
    expect(fatal).toHaveLength(FATAL_REASONS.length);
    expect(FATAL_CLOSE_CODES).toEqual(Object.fromEntries(fatal.map(([r, code]) => [code, r])));
  });

  it("aucun autre code du protocole n'est fatal (délai de poignée de main, message invalide)", () => {
    for (const [reason, code] of Object.entries(BRIDGE_CLOSE_CODES)) {
      if (!FATAL_REASONS.includes(reason)) expect(FATAL_CLOSE_CODES[code]).toBeUndefined();
    }
  });

  it("chaque raison du protocole est classée (aucun nouveau code oublié)", () => {
    const known = [...FATAL_REASONS, "handshake_timeout", "invalid_message"].sort();
    expect(Object.keys(BRIDGE_CLOSE_CODES).sort()).toEqual(known);
  });
});
