import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const read = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "deliverable.read",
    requestId: "req_1-A",
    workingDirectory: "projet",
    path: "docs/plan.md",
    ...over,
  });

describe("deliverable.read / deliverable.reveal", () => {
  it("traduit une lecture valide", () => {
    expect(parseAppCommand(read())).toEqual({
      ok: true,
      command: {
        kind: "deliverableRead",
        request: { requestId: "req_1-A", workingDirectory: "projet", path: "docs/plan.md" },
      },
    });
  });

  it("traduit une révélation valide", () => {
    expect(parseAppCommand(read({ type: "deliverable.reveal" }))).toEqual({
      ok: true,
      command: {
        kind: "deliverableReveal",
        request: { requestId: "req_1-A", workingDirectory: "projet", path: "docs/plan.md" },
      },
    });
  });

  it.each([
    ["absent", undefined],
    ["vide", ""],
    ["espace", "a b"],
    ["slash", "a/b"],
    ["trop long", "a".repeat(65)],
    ["nombre", 12],
    ["accent", "é"],
  ])("requestId invalide (%s) : error", (_name, requestId) => {
    const raw = read({ requestId });
    const parsed = parseAppCommand(raw);
    expect(parsed.ok).toBe(false);
    const rev = parseAppCommand(read({ type: "deliverable.reveal", requestId }));
    expect(rev.ok).toBe(false);
  });

  it("accepte un requestId de 64 caractères", () => {
    expect(parseAppCommand(read({ requestId: "a".repeat(64) })).ok).toBe(true);
  });

  it("workingDirectory ou path non textuels : la forme est refusée plus loin (invalid_request), jamais lue", () => {
    expect(parseAppCommand(read({ path: 12 }))).toEqual({
      ok: true,
      command: {
        kind: "deliverableRead",
        request: { requestId: "req_1-A", workingDirectory: "projet", path: "" },
      },
    });
    expect(parseAppCommand(read({ workingDirectory: null }))).toEqual({
      ok: true,
      command: {
        kind: "deliverableRead",
        request: { requestId: "req_1-A", workingDirectory: "", path: "docs/plan.md" },
      },
    });
  });

  it("transmet tel quel un chemin hostile (la validation est celle du cas d'usage, pas de normalisation ici)", () => {
    const parsed = parseAppCommand(read({ path: "../../etc/passwd" }));
    expect(parsed).toMatchObject({
      ok: true,
      command: { request: { path: "../../etc/passwd" } },
    });
  });

  it("ignore les champs superflus", () => {
    const parsed = parseAppCommand(read({ extra: "x", mime: "text/html" }));
    expect(parsed).toEqual({
      ok: true,
      command: {
        kind: "deliverableRead",
        request: { requestId: "req_1-A", workingDirectory: "projet", path: "docs/plan.md" },
      },
    });
  });
});

describe("deliverable.read — mode (#153)", () => {
  const modeOf = (over: Record<string, unknown>) => {
    const parsed = parseAppCommand(read(over));
    if (!parsed.ok || parsed.command.kind !== "deliverableRead")
      throw new Error("lecture attendue");
    return parsed.command.request.mode;
  };

  it("absent : aucun mode dans la requête (lecture brute)", () => {
    expect(modeOf({})).toBeUndefined();
  });

  it("raw et compiled sont transmis", () => {
    expect(modeOf({ mode: "raw" })).toBe("raw");
    expect(modeOf({ mode: "compiled" })).toBe("compiled");
  });

  it.each([
    ["inconnu", "minified"],
    ["casse", "Compiled"],
    ["nombre", 1],
    ["nul", null],
    ["objet", {}],
    ["vide", ""],
  ])(
    "valeur hors DELIVERABLE_READ_MODES (%s) : mode invalide, requestId conservé",
    (_name, mode) => {
      expect(modeOf({ mode })).toBe("invalid");
    },
  );

  it("deliverable.reveal ignore le mode", () => {
    expect(parseAppCommand(read({ type: "deliverable.reveal", mode: "compiled" }))).toEqual({
      ok: true,
      command: {
        kind: "deliverableReveal",
        request: { requestId: "req_1-A", workingDirectory: "projet", path: "docs/plan.md" },
      },
    });
  });
});
