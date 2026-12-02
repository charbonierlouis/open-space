import { describe, expect, it } from "vitest";
import { FakeCompanyApi } from "../../../testing/fake-company-api";
import { err } from "../domain/result";
import { RenameMyCompany } from "./rename-my-company";

describe("RenameMyCompany : renommer son entreprise depuis le navigateur", () => {
  it("envoie le nom sans espaces superflus et renvoie l'entreprise renommée", async () => {
    const api = new FakeCompanyApi();
    const result = await new RenameMyCompany(api).execute("  Studio Louis  ");
    expect(api.calls).toEqual(["rename:Studio Louis"]);
    expect(result.ok && result.value.name).toBe("Studio Louis");
  });

  it("refuse un nom vide sans appeler l'API", async () => {
    const api = new FakeCompanyApi();
    const result = await new RenameMyCompany(api).execute("   ");
    expect(api.calls).toEqual([]);
    expect(result).toEqual({
      ok: false,
      error: {
        kind: "rejected",
        code: "invalid",
        field: "name",
        message: "Ce champ doit contenir de 1 à 80 caractères.",
      },
    });
  });

  it("refuse un nom trop long sans appeler l'API", async () => {
    const api = new FakeCompanyApi();
    const result = await new RenameMyCompany(api).execute("x".repeat(81));
    expect(api.calls).toEqual([]);
    expect(result.ok).toBe(false);
  });

  it("transmet le refus ou l'indisponibilité de l'API", async () => {
    const api = new FakeCompanyApi();
    api.renameResult = err({ kind: "unavailable" });
    expect(await new RenameMyCompany(api).execute("Studio")).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
    api.renameResult = err({ kind: "unauthenticated" });
    expect(await new RenameMyCompany(api).execute("Studio")).toEqual({
      ok: false,
      error: { kind: "unauthenticated" },
    });
  });
});
