import { describe, expect, it } from "vitest";
import { createCameraCommands, type CameraCommand } from "./camera-commands";

describe("createCameraCommands (canal de commandes de la caméra)", () => {
  it("transmet chaque commande à l'abonné", () => {
    const commands = createCameraCommands();
    const received: CameraCommand[] = [];
    commands.subscribe((command) => received.push(command));
    commands.zoomIn();
    commands.zoomOut();
    commands.fit();
    expect(received).toEqual(["zoom-in", "zoom-out", "fit"]);
  });

  it("ignore les commandes sans abonné (scène pas encore chargée)", () => {
    const commands = createCameraCommands();
    expect(() => commands.fit()).not.toThrow();
  });

  it("n'envoie plus rien après le désabonnement, qui est idempotent", () => {
    const commands = createCameraCommands();
    const received: CameraCommand[] = [];
    const unsubscribe = commands.subscribe((command) => received.push(command));
    commands.zoomIn();
    unsubscribe();
    unsubscribe();
    commands.zoomIn();
    expect(received).toEqual(["zoom-in"]);
  });

  it("sert plusieurs abonnés sans que l'un retire l'autre", () => {
    const commands = createCameraCommands();
    const first: CameraCommand[] = [];
    const second: CameraCommand[] = [];
    const stopFirst = commands.subscribe((c) => first.push(c));
    commands.subscribe((c) => second.push(c));
    stopFirst();
    commands.fit();
    expect(first).toEqual([]);
    expect(second).toEqual(["fit"]);
  });
});
