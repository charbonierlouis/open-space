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

  it("n'est pas prêt sans abonné, prêt dès que la scène s'abonne, et plus après son départ", () => {
    const commands = createCameraCommands();
    expect(commands.isReady()).toBe(false);
    const stop = commands.subscribe(() => {});
    expect(commands.isReady()).toBe(true);
    stop();
    expect(commands.isReady()).toBe(false);
  });

  it("reste prêt tant qu'un abonné au moins est présent", () => {
    const commands = createCameraCommands();
    const stopFirst = commands.subscribe(() => {});
    const stopSecond = commands.subscribe(() => {});
    stopFirst();
    expect(commands.isReady()).toBe(true);
    stopSecond();
    expect(commands.isReady()).toBe(false);
  });

  it("prévient les observateurs seulement quand l'état prêt change", () => {
    const commands = createCameraCommands();
    let notifications = 0;
    const stopWatching = commands.onReadyChange(() => notifications++);
    const stopFirst = commands.subscribe(() => {});
    const stopSecond = commands.subscribe(() => {});
    expect(notifications).toBe(1);
    stopFirst();
    expect(notifications).toBe(1);
    stopSecond();
    expect(notifications).toBe(2);
    stopWatching();
    stopWatching();
    commands.subscribe(() => {});
    expect(notifications).toBe(2);
  });

  it("signale l'échec de la scène une fois, aux observateurs", () => {
    const commands = createCameraCommands();
    let notifications = 0;
    commands.onReadyChange(() => notifications++);
    expect(commands.hasFailed()).toBe(false);
    commands.reportFailure();
    commands.reportFailure();
    expect(commands.hasFailed()).toBe(true);
    expect(notifications).toBe(1);
  });
});
