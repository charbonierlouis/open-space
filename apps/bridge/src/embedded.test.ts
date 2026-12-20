import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PROTOCOL_VERSION } from "@open-space/shared/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { BridgeServer } from "./interface/ws/bridge-server";
import { startEmbeddedBridge } from "./embedded";
import {
  FakeBrowserDriver,
  FakeBrowserInstaller,
  FakeBrowserLocator,
} from "./testing/fake-browser-ports";
import {
  FakeClaudeConnectorCatalog,
  FakeClaudeConnectorLogin,
  FakeClaudeMcpCli,
} from "./testing/fake-claude-connector-ports";
import { FakeLogger } from "./testing/fake-logger";
import {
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
      consent: new FakeLocalConsent(),
    },
    // Jamais la vraie CLI Claude ni un vrai terminal (#290).
    connectors: {
      catalog: new FakeClaudeConnectorCatalog(),
      cli: new FakeClaudeMcpCli(),
      login: new FakeClaudeConnectorLogin(),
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
  it("le consentement local fourni par l'hôte reçoit les demandes d'ajout d'un connecteur", async () => {
    const d = doubles();
    const started = await startEmbeddedBridge({
      env: { OPEN_SPACE_BRIDGE_PORT: "0" },
      home,
      ...d,
    });
    server = started.server;
    const issued = started.issueLinkCode();
    if (!("code" in issued)) throw new Error("code attendu");
    const ws = new WebSocket(`ws://127.0.0.1:${started.server.port}`, {
      origin: "http://localhost:3000",
    });
    try {
      await new Promise<void>((resolve, reject) => {
        ws.once("open", resolve);
        ws.once("error", reject);
      });
      ws.send(
        JSON.stringify({ type: "app.pair", protocolVersion: PROTOCOL_VERSION, code: issued.code }),
      );
      await new Promise((resolve) => ws.once("message", resolve));
      ws.send(
        JSON.stringify({
          type: "connector.add",
          requestId: "req-1",
          connector: { name: "slack", transport: "http", url: "https://mcp.example.com/slack" },
        }),
      );
      await vi.waitFor(() => expect(d.tools.consent.asked).toHaveLength(1));
      expect(d.tools.consent.asked[0]!.collects).toBe("access_key");
    } finally {
      ws.terminate();
    }
  });
});

describe("startEmbeddedBridge : agents en cours (#81)", () => {
  it("runningAgents vaut 0 sans tâche en cours", async () => {
    const started = await startEmbeddedBridge({
      env: { OPEN_SPACE_BRIDGE_PORT: "0" },
      home,
      ...doubles(),
    });
    server = started.server;
    expect(started.runningAgents()).toBe(0);
  });
});
