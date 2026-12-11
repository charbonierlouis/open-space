import { MAX_CEO_DELTA_LENGTH, MAX_CEO_REPLY_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { CeoReplyBuilder } from "./ceo-reply";

describe("CeoReplyBuilder", () => {
  it("rend un morceau par ajout, avec seq depuis 0 sans trou", () => {
    const reply = new CeoReplyBuilder();
    expect(reply.push("Bonjour")).toEqual([{ seq: 0, text: "Bonjour" }]);
    expect(reply.push(" à tous")).toEqual([{ seq: 1, text: " à tous" }]);
    expect(reply.text).toBe("Bonjour à tous");
    expect(reply.truncated).toBe(false);
  });

  it("n'émet rien pour un texte vide", () => {
    const reply = new CeoReplyBuilder();
    expect(reply.push("")).toEqual([]);
    expect(reply.push("a")).toEqual([{ seq: 0, text: "a" }]);
  });

  it("neutralise les caractères de contrôle et de direction, sauf le saut de ligne", () => {
    const reply = new CeoReplyBuilder();
    const [delta] = reply.push("a\nb\u0007c‮d");
    expect(delta!.text).toBe("a\nb[U+0007]c[U+202E]d");
    expect(reply.text).toBe("a\nb[U+0007]c[U+202E]d");
  });

  it("découpe un long texte en morceaux d'au plus MAX_CEO_DELTA_LENGTH, concaténation exacte", () => {
    const reply = new CeoReplyBuilder();
    const long = "x".repeat(MAX_CEO_DELTA_LENGTH * 2 + 5);
    const deltas = reply.push(long);
    expect(deltas.map((d) => d.seq)).toEqual([0, 1, 2]);
    expect(deltas.every((d) => d.text.length > 0 && d.text.length <= MAX_CEO_DELTA_LENGTH)).toBe(
      true,
    );
    expect(deltas.map((d) => d.text).join("")).toBe(long);
  });

  it("ne coupe jamais un marqueur [U+XXXX] ni une paire de substitution", () => {
    const reply = new CeoReplyBuilder();
    const deltas = reply.push("a".repeat(MAX_CEO_DELTA_LENGTH - 2) + "\u0007" + "\u{1F600}");
    expect(deltas.map((d) => d.text)).toEqual([
      "a".repeat(MAX_CEO_DELTA_LENGTH - 2),
      "[U+0007]\u{1F600}",
    ]);
    const odd = new CeoReplyBuilder().push("a".repeat(MAX_CEO_DELTA_LENGTH - 1) + "\u{1F600}");
    expect(odd.map((d) => d.text)).toEqual(["a".repeat(MAX_CEO_DELTA_LENGTH - 1), "\u{1F600}"]);
  });

  it("coupe à MAX_CEO_REPLY_LENGTH : truncated, plus aucun morceau ensuite", () => {
    const reply = new CeoReplyBuilder();
    const deltas = reply.push("y".repeat(MAX_CEO_REPLY_LENGTH + 50));
    expect(reply.truncated).toBe(true);
    expect(reply.text).toBe("y".repeat(MAX_CEO_REPLY_LENGTH));
    expect(deltas.map((d) => d.text).join("")).toBe(reply.text);
    expect(reply.push("encore")).toEqual([]);
    expect(reply.text.length).toBe(MAX_CEO_REPLY_LENGTH);
  });

  it("pile à la borne : pas tronquée tant que rien n'est écarté", () => {
    const reply = new CeoReplyBuilder();
    reply.push("z".repeat(MAX_CEO_REPLY_LENGTH));
    expect(reply.truncated).toBe(false);
    expect(reply.push("!")).toEqual([]);
    expect(reply.truncated).toBe(true);
  });

  it("la borne se mesure sur le texte neutralisé, sans couper un marqueur", () => {
    const reply = new CeoReplyBuilder();
    reply.push("a".repeat(MAX_CEO_REPLY_LENGTH - 3) + "\u0007");
    expect(reply.truncated).toBe(true);
    expect(reply.text).toBe("a".repeat(MAX_CEO_REPLY_LENGTH - 3));
  });

  describe("blancs de fin", () => {
    const joined = (deltas: { text: string }[]) => deltas.map((d) => d.text).join("");

    it("retenus jusqu'au morceau suivant : les morceaux émis restent un préfixe du texte", () => {
      const reply = new CeoReplyBuilder();
      const first = reply.push("Bonjour \n\n");
      expect(joined(first)).toBe("Bonjour");
      expect(reply.text).toBe("Bonjour");
      const second = reply.push("monde \n");
      expect(joined([...first, ...second])).toBe("Bonjour \n\nmonde");
      expect(reply.text).toBe("Bonjour \n\nmonde");
      expect(second.map((d) => d.seq)).toEqual([1]);
    });

    it("des blancs seuls en tête ne sont rien émis, et le texte reste vide", () => {
      const reply = new CeoReplyBuilder();
      expect(reply.push("  \n")).toEqual([]);
      expect(reply.text).toBe("");
    });

    it("à la troncature, les blancs retenus sont écartés : toujours un préfixe", () => {
      const reply = new CeoReplyBuilder();
      const a = reply.push("a".repeat(MAX_CEO_REPLY_LENGTH - 1) + " ");
      const b = reply.push("bcd");
      expect(reply.truncated).toBe(true);
      expect(reply.text.startsWith(joined([...a, ...b]))).toBe(true);
      expect(reply.text).not.toMatch(/\s$/u);
    });
  });
});
