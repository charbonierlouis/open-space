import {
  APP_COMMAND_TYPES,
  BRIDGE_EVENT_TYPES,
  type BridgeEvent,
} from "@open-space/shared/contracts";
import { CLAUDE_LOGIN_FAILURE_REASONS } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";

import { parseBridgeEvent } from "./parse-bridge-event";

describe("connexion de Claude depuis le site (#216) : aller-retour de sérialisation", () => {
  it("les trois types sont déclarés dans les listes exhaustives du protocole", () => {
    expect(APP_COMMAND_TYPES).toContain("claude.login");
    expect(BRIDGE_EVENT_TYPES).toContain("claude.login_started");
    expect(BRIDGE_EVENT_TYPES).toContain("claude.login_failed");
    expect(BRIDGE_EVENT_TYPES).not.toContain("claude.login");
  });

  it("claude.login_started survit à JSON.stringify → parseBridgeEvent, sans champ en plus", () => {
    const event: BridgeEvent = { type: "claude.login_started" };
    expect(parseBridgeEvent(JSON.stringify(event))).toEqual(event);
  });

  it.each(CLAUDE_LOGIN_FAILURE_REASONS)(
    "claude.login_failed (%s) fait l'aller-retour",
    (reason) => {
      const event: BridgeEvent = { type: "claude.login_failed", reason };
      expect(parseBridgeEvent(JSON.stringify(event))).toEqual(event);
    },
  );

  it("rejette les entrées invalides (JSON cassé, non-chaîne, type voisin inconnu)", () => {
    expect(parseBridgeEvent("{")).toBeNull();
    expect(parseBridgeEvent(42)).toBeNull();
    expect(parseBridgeEvent(JSON.stringify({ type: "claude.login_done" }))).toBeNull();
    expect(parseBridgeEvent(JSON.stringify(null))).toBeNull();
  });
});
