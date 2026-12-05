import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BridgeServer } from "./interface/ws/bridge-server";
import { startEmbeddedBridge } from "./embedded";
import {
  FakeBrowserDriver,
  FakeBrowserInstaller,
  FakeBrowserLocator,
} from "./testing/fake-browser-ports";
import { FakeLogger } from "./testing/fake-logger";
import {
  FakeCredentialStore,
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "./testing/fake-tool-ports";

let home: string;
let server: BridgeServer | undefined;
beforeEach(() => {
  home = realpathSync(mkdtempSync(path.join(tmpdir(), "os-embedded-")));
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  rmSync(home, { recursive: true, force: true });
});

/** Doubles des adapters : le test ne touche ni au trousseau, ni au terminal, ni au navigateur. */
const doubles = () => {
  const locator = new FakeBrowserLocator(null);
  return {
    logger: new FakeLogger(),
    tools: {
      hasher: new FakeHasher(),
      resolver: new FakeProgramResolver(),
      registry: new FakeToolApprovalRegistry(),
      credentials: new FakeCredentialStore(),
      consent: new FakeLocalConsent(),
    },
    browser: {
      locator,
      installer: new FakeBrowserInstaller(locator),
      driver: new FakeBrowserDriver(),
    },
  };
};

describe("startEmbeddedBridge", () => {
  it("charge la configuration depuis l'environnement et n'écoute que sur 127.0.0.1", async () => {
    const workspace = path.join(home, "Espaces");
    const started = await startEmbeddedBridge({
      env: { OPEN_SPACE_BRIDGE_PORT: "0", OPEN_SPACE_WORKSPACE_ROOT: workspace },
      home,
      ...doubles(),
    });
    server = started.server;
    expect(started.server.host).toBe("127.0.0.1");
    expect(started.server.port).toBeGreaterThan(0);
    expect(started.config.workspaceRoot).toBe(workspace);
    expect(started.config.host).toBe("127.0.0.1");
  });

  it("une variable d'environnement ne peut pas changer l'adresse d'écoute", async () => {
    const started = await startEmbeddedBridge({
      env: { OPEN_SPACE_BRIDGE_PORT: "0", OPEN_SPACE_BRIDGE_HOST: "0.0.0.0", HOST: "0.0.0.0" },
      home,
      ...doubles(),
    });
    server = started.server;
    expect(started.server.host).toBe("127.0.0.1");
  });

  it("transmet les crochets de composition (écoute)", async () => {
    let listening = 0;
    const started = await startEmbeddedBridge({
      env: { OPEN_SPACE_BRIDGE_PORT: "0" },
      home,
      onListening: () => (listening += 1),
      ...doubles(),
    });
    server = started.server;
    expect(listening).toBe(1);
  });

  it("issueLinkCode émet un code de lien de 2 min, distinct à chaque demande, sans rien journaliser", async () => {
    const d = doubles();
    const started = await startEmbeddedBridge({
      env: { OPEN_SPACE_BRIDGE_PORT: "0" },
      home,
      ...d,
    });
    server = started.server;
    const first = started.issueLinkCode();
    const second = started.issueLinkCode();
    if (!("code" in first) || !("code" in second)) throw new Error("code attendu");
    expect(first.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(second.code).not.toBe(first.code);
    expect(first.expiresAt).toBeGreaterThan(Date.now());
    expect(JSON.stringify(d.logger)).not.toContain(first.code);
  });
});
