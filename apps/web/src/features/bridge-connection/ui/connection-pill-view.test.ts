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

describe("connectionPill : Claude sur l'ordinateur (#163)", () => {
  it("relié mais Claude non connecté : avertissement", () => {
    expect(connectionPill("connected", "signed_out")).toEqual({
      label: "Claude non connecté",
      compactLabel: "Claude déconnecté",
      tone: "warning",
    });
  });

  it("Claude connecté ou état inconnu : « Ordinateur relié »", () => {
    for (const claude of ["signed_in", "unknown"] as const) {
      expect(connectionPill("connected", claude).label).toBe("Ordinateur relié");
    }
  });

  it("ordinateur non relié : l'état de Claude n'est pas affiché", () => {
    expect(connectionPill("disconnected", "signed_out").tone).toBe("offline");
  });
});

describe("connectionPill : mise à jour de l'assistant (#155)", () => {
  it("mise à jour requise : avertissement", () => {
    expect(connectionPill("update_required")).toEqual({
      label: "Mise à jour nécessaire",
      compactLabel: "Mise à jour",
      tone: "warning",
    });
  });

  it("redémarrage après mise à jour : en cours, pas « non relié »", () => {
    expect(connectionPill("disconnected", "unknown", true)).toEqual({
      label: "Redémarrage…",
      compactLabel: "Redémarrage…",
      tone: "pending",
    });
  });
});

describe("connectionPill : connexion à Claude en cours (#216)", () => {
  it.each(["starting", "waiting"] as const)(
    "relié, connexion %s : « Connexion à Claude… » qui pulse (pending)",
    (phase) => {
      expect(connectionPill("connected", "signed_out", false, phase)).toEqual({
        label: "Connexion à Claude…",
        compactLabel: "Connexion à Claude…",
        tone: "pending",
      });
    },
  );

  it("connexion échouée ou au repos : la pastille reste ambre", () => {
    expect(connectionPill("connected", "signed_out", false, "failed").tone).toBe("warning");
    expect(connectionPill("connected", "signed_out", false, "idle").label).toBe(
      "Claude non connecté",
    );
  });

  it("connecté : vert, « Ordinateur relié »", () => {
    expect(connectionPill("connected", "signed_in", false, "connected").label).toBe(
      "Ordinateur relié",
    );
  });

  it("une liaison perdue prime sur la connexion en cours", () => {
    expect(connectionPill("disconnected", "unknown", false, "waiting").label).toBe(
      "Ordinateur non relié",
    );
  });
});
