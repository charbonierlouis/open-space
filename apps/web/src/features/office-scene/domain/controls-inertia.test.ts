import { describe, expect, it } from "vitest";
import { flushInertia } from "./controls-inertia";

/** Contrôles factices : enregistrent l'état de l'amortissement à chaque `update`. */
function fakeControls(enableDamping: boolean) {
  const updates: boolean[] = [];
  return {
    enableDamping,
    updates,
    update() {
      updates.push(this.enableDamping);
    },
  };
}

describe("flushInertia (recadrage sans reste d'inertie du pan)", () => {
  it("applique le reste d'inertie d'un coup : une mise à jour avec l'amortissement coupé", () => {
    const controls = fakeControls(true);
    flushInertia(controls);
    expect(controls.updates).toEqual([false]);
  });

  it("rétablit l'amortissement ensuite", () => {
    const controls = fakeControls(true);
    flushInertia(controls);
    expect(controls.enableDamping).toBe(true);
  });

  it("ne réactive pas un amortissement qui était coupé", () => {
    const controls = fakeControls(false);
    flushInertia(controls);
    expect(controls.enableDamping).toBe(false);
  });

  it("rétablit l'amortissement même si la mise à jour échoue", () => {
    const controls = {
      enableDamping: true,
      update() {
        throw new Error("échec");
      },
    };
    expect(() => flushInertia(controls)).toThrow("échec");
    expect(controls.enableDamping).toBe(true);
  });
});
