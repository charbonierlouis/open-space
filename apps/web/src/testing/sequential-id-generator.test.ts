import { describe, expect, it } from "vitest";
import { SequentialIdGenerator } from "./sequential-id-generator";

describe("SequentialIdGenerator", () => {
  it("génère des identifiants séquentiels avec le préfixe", () => {
    const ids = new SequentialIdGenerator("id");
    expect([ids.newId(), ids.newId()]).toEqual(["id-1", "id-2"]);
    expect(new SequentialIdGenerator("x").newId()).toBe("x-1");
  });
});
