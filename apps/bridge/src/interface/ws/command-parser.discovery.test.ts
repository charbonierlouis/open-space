import { MAX_STORED_SECRETS_ENTRIES, MAX_TOOL_ID_LENGTH } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

const store = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "tools.store_secrets",
    requestId: "req-1",
    entries: [{ entryId: "AbC_def-123", toolId: "github" }],
    ...over,
  });

describe("tools.discover", () => {
  it("sans paramètre : demande de découverte (aucun champ du message n'est lu)", () => {
    expect(parseAppCommand(JSON.stringify({ type: "tools.discover" }))).toEqual({
      ok: true,
      command: { kind: "discoverTools" },
    });
    expect(
      parseAppCommand(JSON.stringify({ type: "tools.discover", path: "/etc/passwd", file: "x" })),
    ).toEqual({ ok: true, command: { kind: "discoverTools" } });
  });
});

describe("tools.store_secrets", () => {
  it("couples valides : requestId et couples entryId → toolId, champs superflus retirés", () => {
    const result = parseAppCommand(
      store({
        entries: [
          { entryId: "a1", toolId: "github", secret: "FAUX" },
          { entryId: "a2", toolId: "Mauvais Id" },
        ],
      }),
    );
    expect(result).toEqual({
      ok: true,
      command: {
        kind: "storeToolSecrets",
        requestId: "req-1",
        entries: [
          { entryId: "a1", toolId: "github" },
          // L'identifiant d'outil n'est pas jugé ici : le bridge répond `invalid_tool_id` pour ce couple.
          { entryId: "a2", toolId: "Mauvais Id" },
        ],
      },
    });
  });

  it("de 1 à MAX_STORED_SECRETS_ENTRIES couples", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_v, i) => ({ entryId: `e${i}`, toolId: "t" }));
    expect(parseAppCommand(store({ entries: many(MAX_STORED_SECRETS_ENTRIES) })).ok).toBe(true);
    for (const entries of [[], many(MAX_STORED_SECRETS_ENTRIES + 1), "x", undefined, {}]) {
      expect(parseAppCommand(store({ entries }))).toEqual({
        ok: false,
        error: expect.stringContaining("tools.store_secrets"),
        requestId: "req-1",
      });
    }
  });

  it.each([
    [{ entryId: "a b", toolId: "t" }],
    [{ entryId: "", toolId: "t" }],
    [{ entryId: "a".repeat(65), toolId: "t" }],
    [{ entryId: 3, toolId: "t" }],
    [{ entryId: "a", toolId: 3 }],
    [{ entryId: "a", toolId: "t".repeat(MAX_TOOL_ID_LENGTH + 1) }],
    [{ entryId: "a" }],
    ["texte"],
    [null],
  ])("couple mal formé (%j) : error avec le requestId, rien n'est rangé", (entry) => {
    expect(parseAppCommand(store({ entries: [entry] }))).toEqual({
      ok: false,
      error: expect.stringContaining("tools.store_secrets"),
      requestId: "req-1",
    });
  });

  it("entryId en double : refusé", () => {
    const result = parseAppCommand(
      store({
        entries: [
          { entryId: "a", toolId: "x" },
          { entryId: "a", toolId: "y" },
        ],
      }),
    );
    expect(result).toMatchObject({ ok: false, requestId: "req-1" });
  });

  it.each([undefined, "", "a b", "a".repeat(65), 3, null])(
    "requestId illisible (%j) : error sans requestId",
    (requestId) => {
      const result = parseAppCommand(store({ requestId }));
      expect(result).toEqual({ ok: false, error: expect.stringContaining("requestId") });
    },
  );
});
