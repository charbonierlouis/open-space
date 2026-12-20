import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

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

  it("tools.store_secrets n'existe plus (#290) : type de commande inconnu", () => {
    const result = parseAppCommand(
      JSON.stringify({
        type: "tools.store_secrets",
        requestId: "req-1",
        entries: [{ entryId: "a1", toolId: "github" }],
      }),
    );
    expect(result.ok).toBe(false);
  });
});
