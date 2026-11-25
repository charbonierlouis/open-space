import { describe, expect, it } from "vitest";
import type { BridgeStatus } from "../domain/connection-state";
import { connectionPill } from "./connection-pill-view";

describe("connectionPill (pastille de l'en-tête)", () => {
  it("annonce « Ordinateur relié » quand le bridge est connecté", () => {
    expect(connectionPill("connected")).toEqual({
      label: "Ordinateur relié",
      compactLabel: "Relié",
      tone: "connected",
    });
  });

  it("annonce « Ordinateur non relié » pour tout état sans connexion", () => {
    const offline: BridgeStatus[] = ["idle", "disconnected", "rejected"];
    for (const status of offline) {
      expect(connectionPill(status)).toEqual({
        label: "Ordinateur non relié",
        compactLabel: "Non relié",
        tone: "offline",
      });
    }
  });

  it("signale la tentative en cours sans dire « relié »", () => {
    expect(connectionPill("connecting")).toEqual({
      label: "Connexion…",
      compactLabel: "Connexion…",
      tone: "pending",
    });
  });
});
