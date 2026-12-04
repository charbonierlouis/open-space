import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PairingCodeDisplay } from "./application/ports/pairing-code-display";
import type { IssuedPairingCode } from "./domain/connection/pairing-desk";
import { composeBridge } from "./composition";
import {
  FakeCredentialStore,
  FakeHasher,
  FakeLocalConsent,
  FakeProgramResolver,
  FakeToolApprovalRegistry,
} from "./testing/fake-tool-ports";
import { loadConfig } from "./infrastructure/config/load-config";
import { CryptoPairingSecrets } from "./infrastructure/system/crypto-pairing-secrets";
import { FakeLogger } from "./testing/fake-logger";
import { ManualScheduler } from "./testing/manual-scheduler";

class FixedSecrets extends CryptoPairingSecrets {
  private n = 0;
  override generatePairingCode(): string {
    return `ZQXJK${++this.n}`;
  }
}

class CountingDisplay implements PairingCodeDisplay {
  readonly shown: IssuedPairingCode[] = [];
  show(code: IssuedPairingCode): void {
    this.shown.push(code);
  }
  showLocked(): void {}
}

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-compose-")));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

const config = () => ({
  ...loadConfig({}),
  port: 0,
  workspaceRoot: root,
  dataDir: path.join(root, ".open-space"),
});

/** Doubles des adapters d'outils : le test ne touche ni au trousseau ni au terminal. */
const fakeTools = () => ({
  hasher: new FakeHasher(),
  resolver: new FakeProgramResolver(),
  registry: new FakeToolApprovalRegistry(),
  credentials: new FakeCredentialStore(),
  consent: new FakeLocalConsent(),
});

describe("composeBridge", () => {
  it("le code d'appairage n'atteint jamais le Logger, il va sur la sortie du terminal", async () => {
    const written: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation(((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    }) as typeof process.stdout.write);
    const logger = new FakeLogger();
    const server = await composeBridge(config(), {
      tools: fakeTools(),
      logger,
      pairingSecrets: new FixedSecrets(),
      scheduler: new ManualScheduler(),
    });
    await server.close();
    expect(logger.infos.join("\n")).not.toMatch(/ZQX-?JK1/);
    expect(logger.errors.join("\n")).not.toMatch(/ZQX-?JK1/);
    expect(written.join("")).toContain("ZQX-JK1");
  });

  it("l'arrêt du serveur arrête la rotation : plus aucun code n'est émis ensuite", async () => {
    const scheduler = new ManualScheduler();
    const display = new CountingDisplay();
    const server = await composeBridge(config(), {
      tools: fakeTools(),
      logger: new FakeLogger(),
      pairingSecrets: new FixedSecrets(),
      pairingDisplay: display,
      scheduler,
    });
    expect(display.shown).toHaveLength(1);
    await server.close();
    scheduler.fireAll();
    expect(display.shown).toHaveLength(1);
  });
});
