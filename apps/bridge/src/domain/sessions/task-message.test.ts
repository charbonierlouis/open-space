import { MAX_PENDING_TASK_MESSAGES } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { TaskMessageLedger, toAgentText } from "./task-message";

describe("toAgentText (#420)", () => {
  it("laisse un texte ordinaire intact", () => {
    expect(toAgentText("Utilise plutôt le bleu\nde la charte.")).toBe(
      "Utilise plutôt le bleu\nde la charte.",
    );
  });

  it.each(["@../secret.txt", 'lis @"C:/Users/x/.ssh/id"', "voir\n@/etc/passwd", "(@serveur:doc)"])(
    "ne laisse aucune arobase au moteur, qui joindrait le fichier sans passer par la garde : %s",
    (text) => {
      const sent = toAgentText(text);
      expect(sent).not.toContain("@");
      expect(sent).toContain("＠");
      // L'agent sait lire le caractère de remplacement (ex. un nom de paquet).
      expect(sent).toMatch(/arobase/);
    },
  );

  it("ne commence jamais par « / » : le moteur y verrait une commande", () => {
    expect(toAgentText("/clear").startsWith("/")).toBe(false);
  });
});

describe("TaskMessageLedger (#420)", () => {
  it("accepte un message, puis le marque lu une seule fois", () => {
    const ledger = new TaskMessageLedger();
    expect(ledger.accept("m1", "a")).toBe("accepted");
    expect(ledger.statusOf("m1")).toBe("sent");
    expect(ledger.markRead("m1")).toBe(true);
    expect(ledger.statusOf("m1")).toBe("read");
    expect(ledger.markRead("m1")).toBe(false);
    expect(ledger.markRead("inconnu")).toBe(false);
  });

  it("reconnaît un renvoi du même message, lu ou non", () => {
    const ledger = new TaskMessageLedger();
    ledger.accept("m1", "a");
    expect(ledger.accept("m1", "a")).toBe("duplicate");
    ledger.markRead("m1");
    expect(ledger.accept("m1", "a")).toBe("duplicate");
  });

  it("borne les messages NON LUS : une lecture libère une place", () => {
    const ledger = new TaskMessageLedger();
    for (let i = 0; i < MAX_PENDING_TASK_MESSAGES; i += 1) ledger.accept(`m${i}`, "x");
    expect(ledger.accept("trop", "x")).toBe("too_many_pending");
    expect(ledger.statusOf("trop")).toBeUndefined();
    ledger.markRead("m0");
    expect(ledger.accept("trop", "x")).toBe("accepted");
  });

  it("retire un message que la session n'a pas pu prendre", () => {
    const ledger = new TaskMessageLedger();
    ledger.accept("m1", "a");
    ledger.withdraw("m1");
    expect(ledger.statusOf("m1")).toBeUndefined();
  });

  it("rend les messages non lus dans l'ordre d'envoi", () => {
    const ledger = new TaskMessageLedger();
    ledger.accept("m1", "a");
    ledger.accept("m2", "b");
    ledger.accept("m3", "c");
    ledger.markRead("m2");
    expect(ledger.unread()).toEqual([
      { messageId: "m1", text: "a" },
      { messageId: "m3", text: "c" },
    ]);
  });
});
