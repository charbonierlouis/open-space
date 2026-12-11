import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

// TODO(#192) : la sonde n'est pas encore implémentée côté bridge. En attendant, `tools.probe` est
// refusée comme une commande inconnue (aucune requête), avec le `requestId` s'il est lisible pour que
// le site rattache le refus à sa demande.
describe("tools.probe (pas encore prise en charge)", () => {
  it("refusée comme une commande inconnue, avec le requestId lisible", () => {
    expect(
      parseAppCommand(
        JSON.stringify({ type: "tools.probe", requestId: "probe-1", url: "https://x.test/mcp" }),
      ),
    ).toEqual({ ok: false, error: "type de commande inconnu", requestId: "probe-1" });
  });

  it("requestId illisible : refus sans requestId", () => {
    expect(
      parseAppCommand(JSON.stringify({ type: "tools.probe", requestId: "a b", url: "x" })),
    ).toEqual({ ok: false, error: "type de commande inconnu" });
    expect(parseAppCommand(JSON.stringify({ type: "tools.probe" }))).toEqual({
      ok: false,
      error: "type de commande inconnu",
    });
  });
});
