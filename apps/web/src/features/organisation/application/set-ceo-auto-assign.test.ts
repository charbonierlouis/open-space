import { describe, expect, it } from "vitest";
import { FakeCompanyApi } from "../../../testing/fake-company-api";
import { err } from "../domain/result";
import { SetCeoAutoAssign } from "./set-ceo-auto-assign";

describe("SetCeoAutoAssign : « Laisser le CEO confier directement »", () => {
  it("active le réglage et renvoie l'entreprise à jour", async () => {
    const api = new FakeCompanyApi();
    const result = await new SetCeoAutoAssign(api).execute(true);
    expect(api.calls).toEqual(["ceoAutoAssign:true"]);
    expect(result.ok && result.value.ceoAutoAssign).toBe(true);
  });

  it("le désactive", async () => {
    const api = new FakeCompanyApi();
    const result = await new SetCeoAutoAssign(api).execute(false);
    expect(api.calls).toEqual(["ceoAutoAssign:false"]);
    expect(result.ok && result.value.ceoAutoAssign).toBe(false);
  });

  it("transmet le refus ou la panne", async () => {
    const api = new FakeCompanyApi();
    api.renameResult = err({ kind: "unavailable" });
    expect(await new SetCeoAutoAssign(api).execute(true)).toEqual({
      ok: false,
      error: { kind: "unavailable" },
    });
  });
});
