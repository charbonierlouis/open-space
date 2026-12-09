import { beforeEach, describe, expect, it } from "vitest";
import { FakeBridgeEndpoint } from "../../../testing/fake-bridge-endpoint";
import { FakeBridgeTransport } from "../../../testing/fake-bridge-transport";
import { FakeClock } from "../../../testing/fake-clock";
import { FixedRandom } from "../../../testing/fixed-random";
import { InMemoryPairingStore } from "../../../testing/in-memory-pairing-store";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { OPEN_TIMEOUT_MS } from "../domain/connection-state";
import { BridgeConnection } from "./bridge-connection";
import type { LinkedSignal, LinkFragment } from "./ports";
import { PairWithLink, type LinkOutcome } from "./pair-with-link";

class FakeLinkFragment implements LinkFragment {
  takes = 0;
  constructor(private readonly hash: string) {}
  take(): string {
    this.takes += 1;
    return this.takes === 1 ? this.hash : "";
  }
}

class FakeLinkedSignal implements LinkedSignal {
  notified = 0;
  /** Ce que `store.saved` valait quand on a signalé (le signal vient après l'enregistrement). */
  savedAtNotify: unknown = null;
  constructor(private readonly store: InMemoryPairingStore) {}
  notifyPaired(): void {
    this.notified += 1;
    this.savedAtNotify = this.store.saved;
  }
  onPaired(): () => void {
    return () => {};
  }
}

const VALID = "#code=K7M4QX&port=4400";

describe("PairWithLink : relier l'ordinateur depuis un lien", () => {
  let transport: FakeBridgeTransport;
  let scheduler: ManualScheduler;
  let clock: FakeClock;
  let store: InMemoryPairingStore;
  let connection: BridgeConnection;
  let linked: FakeLinkedSignal;

  const start = (hash: string) => {
    const fragment = new FakeLinkFragment(hash);
    const useCase = new PairWithLink(
      connection,
      store,
      new FakeBridgeEndpoint(),
      fragment,
      clock,
      linked,
    );
    let outcome: LinkOutcome | null = null;
    void useCase.execute().then((result) => (outcome = result));
    return { fragment, useCase, outcome: async () => (await Promise.resolve(), outcome) };
  };

  const elapse = (ms: number) => {
    clock.advance(ms);
    scheduler.advance(ms);
  };

  beforeEach(() => {
    transport = new FakeBridgeTransport();
    scheduler = new ManualScheduler();
    clock = new FakeClock(1_000);
    store = new InMemoryPairingStore();
    linked = new FakeLinkedSignal(store);
    connection = new BridgeConnection({
      transport,
      scheduler,
      clock,
      random: new FixedRandom(1),
    });
  });

  it("envoie le code à l'ouverture, puis enregistre le token ET le port à bridge.paired et arrête la connexion", async () => {
    const run = start(VALID);
    expect(transport.last.url).toBe("ws://bridge.test:4400");
    // Le port n'est pas enregistré avant la réussite : un lien piégé ne change rien durablement.
    expect(store.saved).toEqual({ token: "", port: null });
    transport.last.open();
    expect(transport.last.sent).toEqual([{ type: "Pair", code: "K7M4QX" }]);
    expect(store.saved).toEqual({ token: "", port: null });

    transport.last.receive({ type: "paired", token: "tok-secret" });

    expect(await run.outcome()).toBe("paired");
    expect(store.saved).toEqual({ token: "tok-secret", port: 4400 });
    expect(transport.last.closed).toBe(true);
    expect(connection.state.status).toBe("idle");
    expect(connection.activeUrl).toBeNull();
  });

  it("ne stocke jamais le code", async () => {
    const run = start(VALID);
    transport.last.open();
    transport.last.receive({ type: "paired", token: "tok-secret" });
    await run.outcome();
    expect(JSON.stringify(store.saved)).not.toContain("K7M4QX");
  });

  it.each([
    ["code mal formé", "#code=FAUX&port=4400"],
    ["port invalide", "#code=K7M4QX&port=0"],
    ["paramètre en trop", "#code=K7M4QX&port=4400&x=1"],
  ])(
    "lien incomplet (%s) : rien n'est ouvert ni envoyé, rien n'est enregistré",
    async (_n, hash) => {
      const run = start(hash);
      expect(await run.outcome()).toBe("incomplete");
      expect(transport.connections).toHaveLength(0);
      expect(store.saved).toEqual({ token: "", port: null });
    },
  );

  it("fragment vide (page ouverte à la main) : aucune invitation, rien d'ouvert ni de signalé", async () => {
    const run = start("");
    expect(await run.outcome()).toBe("no_invitation");
    expect(transport.connections).toHaveLength(0);
    expect(linked.notified).toBe(0);
  });

  it("signale « relié » aux autres onglets une fois le token enregistré", async () => {
    const run = start(VALID);
    transport.last.open();
    transport.last.receive({ type: "paired", token: "tok-secret" });
    await run.outcome();
    expect(linked.notified).toBe(1);
    expect(linked.savedAtNotify).toEqual({ token: "tok-secret", port: 4400 });
  });

  it("ne signale rien quand la liaison échoue", async () => {
    const run = start(VALID);
    transport.last.open();
    transport.last.serverClose(4005);
    await run.outcome();
    expect(linked.notified).toBe(0);
  });

  it("prend le fragment une seule fois, même si le cas d'usage est exécuté deux fois (StrictMode)", async () => {
    const run = start(VALID);
    const again = run.useCase.execute();
    transport.last.open();
    transport.last.receive({ type: "paired", token: "tok" });
    expect(await again).toBe("paired");
    expect(await run.outcome()).toBe("paired");
    expect(run.fragment.takes).toBe(1);
    expect(transport.connections).toHaveLength(1);
  });

  it("si la lecture du fragment échoue (SecurityError de replaceState), la page n'attend pas indéfiniment : lien incomplet, rien d'ouvert", async () => {
    const fragment: LinkFragment = {
      take: () => {
        throw new Error("SecurityError");
      },
    };
    const useCase = new PairWithLink(
      connection,
      store,
      new FakeBridgeEndpoint(),
      fragment,
      clock,
      linked,
    );
    await expect(useCase.execute()).resolves.toBe("incomplete");
    expect(transport.connections).toHaveLength(0);
  });

  it.each([
    ["invalid_code", 4005, "expired_or_used"],
    ["too_many_attempts", 4006, "too_many_attempts"],
    ["protocol_mismatch", 4002, "protocol_mismatch"],
  ] as const)("refus %s : %s", async (reason, closeCode, expected) => {
    const run = start(VALID);
    transport.last.open();
    transport.last.receive({ type: "rejected", reason, protocolVersion: 1 });
    transport.last.serverClose(closeCode);
    expect(await run.outcome()).toBe(expected);
    expect(store.saved).toEqual({ token: "", port: null });
    expect(connection.state.status).toBe("idle");
  });

  it("assistant trop ancien (refus enrichi) : issue protocol_mismatch", async () => {
    const run = start(VALID);
    transport.last.open();
    transport.last.receive({
      type: "rejected",
      reason: "protocol_mismatch",
      protocolVersion: 11,
      minProtocolVersion: 10,
      outdated: "bridge",
      launchMode: "desktop",
    });
    expect(await run.outcome()).toBe("protocol_mismatch");
  });

  it("site trop ancien : issue app_outdated", async () => {
    const run = start(VALID);
    transport.last.open();
    transport.last.receive({
      type: "rejected",
      reason: "protocol_mismatch",
      protocolVersion: 99,
      minProtocolVersion: 98,
      outdated: "app",
    });
    expect(await run.outcome()).toBe("app_outdated");
  });

  it("liaison perdue après l'envoi du code : interrompue, le code n'est jamais renvoyé", async () => {
    const run = start(VALID);
    transport.last.open();
    transport.last.serverClose(1006);
    expect(await run.outcome()).toBe("interrupted");
    elapse(60_000);
    expect(transport.connections).toHaveLength(1);
    expect(transport.connections[0]!.sent).toEqual([{ type: "Pair", code: "K7M4QX" }]);
    expect(store.saved).toEqual({ token: "", port: null });
  });

  it("socket jamais ouvert après 3 tentatives : bridge introuvable, puis arrêt", async () => {
    const run = start(VALID);
    transport.last.serverClose(1006);
    elapse(1_000);
    expect(await run.outcome()).toBeNull();
    transport.last.serverClose(1006);
    elapse(2_000);
    expect(await run.outcome()).toBeNull();
    transport.last.serverClose(1006);
    expect(await run.outcome()).toBe("bridge_unreachable");
    expect(connection.state.status).toBe("idle");
    const opened = transport.connections.length;
    elapse(120_000);
    expect(transport.connections).toHaveLength(opened);
    expect(transport.connections.every((c) => c.sent.length === 0)).toBe(true);
  });

  it("socket qui ne s'ouvre pas au bout de ~10 s : bridge introuvable", async () => {
    const run = start(VALID);
    elapse(OPEN_TIMEOUT_MS);
    expect(await run.outcome()).toBe("bridge_unreachable");
    expect(connection.state.status).toBe("idle");
    expect(transport.connections.every((c) => c.sent.length === 0)).toBe(true);
  });
});
