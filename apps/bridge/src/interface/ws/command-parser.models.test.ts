import { describe, expect, it } from "vitest";
import { parseAppCommand } from "./command-parser";

describe("models.check", () => {
  it("traduit la demande, sans champ", () => {
    expect(parseAppCommand(JSON.stringify({ type: "models.check" }))).toEqual({
      ok: true,
      command: { kind: "checkModels" },
    });
  });

  it("ignore les champs superflus (rien n'est lu)", () => {
    expect(parseAppCommand(JSON.stringify({ type: "models.check", models: ["opus"] }))).toEqual({
      ok: true,
      command: { kind: "checkModels" },
    });
  });
});
