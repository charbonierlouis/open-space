import { describe, expect, it } from "vitest";
import { ControllableOrganisationApi } from "../../../testing/controllable-organisation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { flush } from "../../../testing/flush";
import {
  completedFixture,
  failedFixture,
  startedFixture,
} from "../../../testing/organisation-fixtures";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { RelayTaskLifecycle } from "./relay-task-lifecycle";
import { SerialQueue } from "./serial-queue";

describe("RelayTaskLifecycle", () => {
  it("relaie l'événement au serveur puis recharge la session", async () => {
    const api = new FakeOrganisationApi();
    const log: string[] = [];
    const relay = new RelayTaskLifecycle(
      api,
      async () => {
        log.push(`reload après ${api.relayed.length} relais`);
      },
      new SerialQueue(),
      new ManualScheduler(),
    );
    expect(await relay.relay(startedFixture("t1"))).toBe("applied");
    expect(api.relayed).toEqual([startedFixture("t1")]);
    expect(log).toEqual(["reload après 1 relais"]);
  });

  it("ne recharge pas quand le serveur ignore l'événement (déjà appliqué par un autre onglet)", async () => {
    const api = new FakeOrganisationApi();
    api.relayOutcome = "ignored";
    let reloads = 0;
    const relay = new RelayTaskLifecycle(
      api,
      async () => void (reloads += 1),
      new SerialQueue(),
      new ManualScheduler(),
    );
    expect(await relay.relay(completedFixture("t1"))).toBe("ignored");
    expect(reloads).toBe(0);
  });

  it("relaie en série : le suivant attend la fin du relais et du rechargement précédents", async () => {
    const api = new ControllableOrganisationApi();
    let reloads = 0;
    const relay = new RelayTaskLifecycle(
      api,
      async () => void (reloads += 1),
      new SerialQueue(),
      new ManualScheduler(),
    );
    const first = relay.relay(startedFixture("t1"));
    const second = relay.relay(completedFixture("t1"));
    await flush();
    expect(api.relayCount).toBe(1);
    api.settleRelay(0);
    await first;
    await flush();
    expect(reloads).toBe(1);
    expect(api.relayCount).toBe(2);
    expect(api.relayRequests.map((e) => e.type)).toEqual(["started", "completed"]);
    api.settleRelay(1);
    await second;
    expect(reloads).toBe(2);
  });

  it("après stop() puis resume(), le relais appelle de nouveau l'API (redémarrage StrictMode)", async () => {
    const api = new FakeOrganisationApi();
    const relay = new RelayTaskLifecycle(
      api,
      async () => undefined,
      new SerialQueue(),
      new ManualScheduler(),
    );
    relay.stop();
    expect(await relay.relay(startedFixture("t1"))).toBe("failed");
    expect(api.relayed).toEqual([]);
    relay.resume();
    expect(await relay.relay(startedFixture("t1"))).toBe("applied");
    expect(api.relayed).toEqual([startedFixture("t1")]);
  });

  it("un rejeu lancé avant stop() ne reprend pas après resume()", async () => {
    const api = new FakeOrganisationApi();
    api.relayFailure = { kind: "unavailable" };
    const scheduler = new ManualScheduler();
    const relay = new RelayTaskLifecycle(
      api,
      async () => undefined,
      new SerialQueue(),
      scheduler,
    );
    const old = relay.relay(startedFixture("t1"));
    await flush();
    relay.stop();
    relay.resume();
    expect(await old).toBe("failed");
  });

  describe("relais en échec : jamais perdu, rejoué en tête de la file", () => {
    const setup = () => {
      const api = new FakeOrganisationApi();
      const scheduler = new ManualScheduler();
      let reloads = 0;
      const relay = new RelayTaskLifecycle(
        api,
        async () => void (reloads += 1),
        new SerialQueue(),
        scheduler,
      );
      return { api, scheduler, relay, reloads: () => reloads };
    };

    it("rejoue un échec passager avec un délai croissant (1 s, 2 s, 4 s…) jusqu'au succès", async () => {
      const { api, scheduler, relay, reloads } = setup();
      api.relayFailure = { kind: "unavailable" };
      const result = relay.relay(completedFixture("t1"));
      await flush();
      expect(api.relayed).toHaveLength(1);
      expect(scheduler.pendingDelays).toEqual([1_000]);
      scheduler.advance(1_000);
      await flush();
      expect(api.relayed).toHaveLength(2);
      expect(scheduler.pendingDelays).toEqual([2_000]);
      scheduler.advance(2_000);
      await flush();
      expect(scheduler.pendingDelays).toEqual([4_000]);
      api.relayFailure = null;
      scheduler.advance(4_000);
      expect(await result).toBe("applied");
      expect(api.relayed.map((e) => e.type)).toEqual([
        "completed",
        "completed",
        "completed",
        "completed",
      ]);
      expect(reloads()).toBe(1);
      expect(scheduler.pendingDelays).toEqual([]);
    });

    it("plafonne le délai à 30 s", async () => {
      const { api, scheduler, relay } = setup();
      api.relayFailure = { kind: "unavailable" };
      void relay.relay(completedFixture("t1"));
      const seen: number[] = [];
      for (let i = 0; i < 9; i += 1) {
        await flush();
        const [delay] = scheduler.pendingDelays;
        seen.push(delay ?? -1);
        scheduler.advance(delay ?? 0);
      }
      expect(seen).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000]);
    });

    it("le relais suivant attend le succès du premier (ordre conservé, rien n'est dépassé)", async () => {
      const { api, scheduler, relay } = setup();
      api.relayFailure = { kind: "unavailable" };
      const first = relay.relay(startedFixture("t1"));
      const second = relay.relay(completedFixture("t1"));
      await flush();
      scheduler.advance(1_000);
      await flush();
      expect(api.relayed.map((e) => e.type)).toEqual(["started", "started"]);
      api.relayFailure = null;
      scheduler.advance(2_000);
      expect(await first).toBe("applied");
      expect(await second).toBe("applied");
      expect(api.relayed.map((e) => e.type)).toEqual([
        "started",
        "started",
        "started",
        "completed",
      ]);
    });

    it("traite un adapter qui lève comme une panne passagère", async () => {
      const { api, scheduler, relay } = setup();
      let calls = 0;
      const original = api.relayLifecycleEvent.bind(api);
      api.relayLifecycleEvent = (event) =>
        ++calls === 1 ? Promise.reject(new Error("réseau")) : original(event);
      const result = relay.relay(startedFixture("t1"));
      await flush();
      scheduler.advance(1_000);
      expect(await result).toBe("applied");
    });

    it("un refus définitif (4xx) est ignoré : pas de rejeu, la file continue", async () => {
      const { api, scheduler, relay, reloads } = setup();
      api.relayFailure = { kind: "rejected", code: "invalid", message: "non" };
      const first = relay.relay(completedFixture("t1"));
      expect(await first).toBe("ignored");
      expect(scheduler.pendingDelays).toEqual([]);
      expect(api.relayed).toHaveLength(1);
      expect(reloads()).toBe(0);
      api.relayFailure = null;
      expect(await relay.relay(completedFixture("t2"))).toBe("applied");
    });

    it("l'arrêt annule le rejeu en attente et rend la main (« failed »)", async () => {
      const { api, scheduler, relay } = setup();
      api.relayFailure = { kind: "unavailable" };
      const result = relay.relay(completedFixture("t1"));
      await flush();
      relay.stop();
      expect(scheduler.pendingDelays).toEqual([]);
      expect(await result).toBe("failed");
      scheduler.advance(120_000);
      await flush();
      expect(api.relayed).toHaveLength(1);
      expect(await relay.relay(completedFixture("t2"))).toBe("failed");
      expect(api.relayed).toHaveLength(1);
    });
  });
});
