import {
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_LENGTH,
  PAIRING_CODE_PATTERN,
} from "@open-space/shared/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsoleLogger } from "./console-logger";
import { CryptoIdGenerator } from "./crypto-id-generator";
import { CryptoPairingSecrets } from "./crypto-pairing-secrets";
import { NodeScheduler } from "./node-scheduler";
import { SystemClock } from "./system-clock";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SystemClock", () => {
  it("lit Date.now à chaque appel (compatible avec les fausses minuteries)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1234);
    expect(new SystemClock().now()).toBe(1234);
  });
});

describe("NodeScheduler", () => {
  it("exécute la tâche après le délai", () => {
    vi.useFakeTimers();
    const task = vi.fn();
    new NodeScheduler().schedule(100, task);
    vi.advanceTimersByTime(99);
    expect(task).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(task).toHaveBeenCalledOnce();
  });

  it("la minuterie est unref : elle ne retient pas le process", () => {
    const timers: Array<{ hasRef(): boolean }> = [];
    const realSetTimeout = globalThis.setTimeout;
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((
      ...args: Parameters<typeof setTimeout>
    ) => {
      const timer = realSetTimeout(...args);
      timers.push(timer);
      return timer;
    }) as typeof setTimeout);
    const cancel = new NodeScheduler().schedule(60_000, () => {});
    expect(timers).toHaveLength(1);
    expect(timers[0]?.hasRef()).toBe(false);
    cancel();
  });

  it("l'annulation empêche l'exécution", () => {
    vi.useFakeTimers();
    const task = vi.fn();
    const cancel = new NodeScheduler().schedule(100, task);
    cancel();
    vi.advanceTimersByTime(200);
    expect(task).not.toHaveBeenCalled();
  });
});

describe("CryptoIdGenerator", () => {
  it("produit des identifiants uniques", () => {
    const ids = new CryptoIdGenerator();
    expect(ids.newRequestId()).not.toBe(ids.newRequestId());
  });
});

describe("CryptoPairingSecrets", () => {
  const secrets = new CryptoPairingSecrets();
  it("génère des tokens base64url de 256 bits, distincts", () => {
    const token = secrets.generateToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(secrets.generateToken()).not.toBe(token);
  });

  it("génère des codes d'appairage de la bonne longueur, dans l'alphabet Crockford", () => {
    for (let i = 0; i < 200; i++) {
      const code = secrets.generatePairingCode();
      expect(code).toHaveLength(PAIRING_CODE_LENGTH);
      expect(code).toMatch(PAIRING_CODE_PATTERN);
      expect([...code].every((c) => PAIRING_CODE_ALPHABET.includes(c))).toBe(true);
    }
  });

  it("utilise tout l'alphabet (tirage sans caractère exclu) et varie d'un appel à l'autre", () => {
    const seen = new Set<string>();
    const codes = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const code = secrets.generatePairingCode();
      codes.add(code);
      for (const c of code) seen.add(c);
    }
    expect(seen.size).toBe(PAIRING_CODE_ALPHABET.length);
    expect(codes.size).toBeGreaterThan(1990);
  });

  it("compare sans fuite sur la longueur", () => {
    expect(secrets.matches("abc", "abc")).toBe(true);
    expect(secrets.matches("abc", "abd")).toBe(false);
    expect(secrets.matches("abc", "abcd")).toBe(false);
  });
});

describe("ConsoleLogger", () => {
  it("écrit sur la console", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    new ConsoleLogger().info("ligne");
    new ConsoleLogger().error("oups");
    expect(log).toHaveBeenCalledWith("ligne");
    expect(error).toHaveBeenCalledWith("oups");
  });

  it("transmet la cause d'une erreur à la console (la trace n'est pas perdue)", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error("boom");
    new ConsoleLogger().error("Erreur serveur WebSocket :", cause);
    expect(error).toHaveBeenCalledWith("Erreur serveur WebSocket :", cause);
  });
});
