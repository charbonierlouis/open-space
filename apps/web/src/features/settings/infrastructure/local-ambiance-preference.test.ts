import { describe, expect, it } from "vitest";
import { LocalAmbiancePreference } from "./local-ambiance-preference";

function storage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("LocalAmbiancePreference : le choix mémorisé dans le navigateur (#245)", () => {
  it("premier lancement : activé", () => {
    expect(new LocalAmbiancePreference(storage()).read()).toBe(true);
  });

  it("le choix survit à un rechargement, dans les deux sens", () => {
    const store = storage();
    new LocalAmbiancePreference(store).write(false);
    expect(new LocalAmbiancePreference(store).read()).toBe(false);
    new LocalAmbiancePreference(store).write(true);
    expect(new LocalAmbiancePreference(store).read()).toBe(true);
  });

  it("valeur illisible : activé", () => {
    const store = storage();
    new LocalAmbiancePreference(store).write(false);
    for (const key of store.data.keys()) store.data.set(key, "n'importe quoi");
    expect(new LocalAmbiancePreference(store).read()).toBe(true);
  });

  it("stockage indisponible : aucune exception, le choix tient pour la durée de la page", () => {
    const preference = new LocalAmbiancePreference({
      getItem: () => {
        throw new Error("interdit");
      },
      setItem: () => {
        throw new Error("plein");
      },
    });
    expect(preference.read()).toBe(true);
    preference.write(false);
    expect(preference.read()).toBe(false);
  });
});
