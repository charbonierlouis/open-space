import { DEFAULT_BRIDGE_PORT } from "@open-space/shared/contracts";
import { describe, expect, it } from "vitest";
import { EnvBridgeEndpoint } from "./bridge-endpoint";

describe("EnvBridgeEndpoint", () => {
  it("construit l'URL sur 127.0.0.1 (le bridge n'écoute qu'en IPv4)", () => {
    expect(new EnvBridgeEndpoint(undefined).urlFor(4400)).toBe("ws://127.0.0.1:4400");
  });

  it("utilise le port configuré s'il est valide", () => {
    expect(new EnvBridgeEndpoint("4500").defaultPort()).toBe(4500);
  });

  it.each([undefined, "", "abc", "0", "70000", "4317.5"])(
    "retombe sur le port par défaut pour %s",
    (configured) => {
      expect(new EnvBridgeEndpoint(configured).defaultPort()).toBe(DEFAULT_BRIDGE_PORT);
    },
  );
});
