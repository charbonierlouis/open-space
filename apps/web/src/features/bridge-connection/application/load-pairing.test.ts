import { describe, expect, it } from "vitest";
import { FakeBridgeEndpoint } from "../../../testing/fake-bridge-endpoint";
import { InMemoryPairingStore } from "../../../testing/in-memory-pairing-store";
import { LoadPairing } from "./load-pairing";

const load = (store: InMemoryPairingStore) =>
  new LoadPairing(store, new FakeBridgeEndpoint(4317)).execute();

describe("LoadPairing", () => {
  it("renvoie l'appairage enregistré", () => {
    expect(load(new InMemoryPairingStore({ token: "tok", port: 4400 }))).toEqual({
      token: "tok",
      port: 4400,
    });
  });

  it("utilise le port par défaut quand aucun port n'est enregistré", () => {
    expect(load(new InMemoryPairingStore({ token: "tok", port: null }))).toEqual({
      token: "tok",
      port: 4317,
    });
  });

  it("sans rien d'enregistré : token vide et port par défaut", () => {
    expect(load(new InMemoryPairingStore())).toEqual({ token: "", port: 4317 });
  });

  it("garde le port enregistré après l'oubli du token", () => {
    expect(load(new InMemoryPairingStore({ token: "", port: 4400 }))).toEqual({
      token: "",
      port: 4400,
    });
  });
});
