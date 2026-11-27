import { describe, expect, it } from "vitest";
import { ControllableOrganisationApi } from "../../../testing/controllable-organisation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { flush } from "../../../testing/flush";
import {
  completedFixture,
  failedFixture,
  startedFixture,
} from "../../../testing/organisation-fixtures";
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
    );
    expect(await relay.relay(startedFixture("t1"))).toBe("applied");
    expect(api.relayed).toEqual([startedFixture("t1")]);
    expect(log).toEqual(["reload après 1 relais"]);
  });

  it("ne recharge pas quand le serveur ignore l'événement (déjà appliqué par un autre onglet)", async () => {
    const api = new FakeOrganisationApi();
    api.relayOutcome = "ignored";
    let reloads = 0;
    const relay = new RelayTaskLifecycle(api, async () => void (reloads += 1), new SerialQueue());
    expect(await relay.relay(completedFixture("t1"))).toBe("ignored");
    expect(reloads).toBe(0);
  });

  it("signale l'échec du relais sans recharger ni lever", async () => {
    const api = new FakeOrganisationApi();
    api.relayFailure = { kind: "unavailable" };
    let reloads = 0;
    const relay = new RelayTaskLifecycle(api, async () => void (reloads += 1), new SerialQueue());
    expect(await relay.relay(failedFixture("t1"))).toBe("failed");
    expect(reloads).toBe(0);
  });

  it("relaie en série : le suivant attend la fin du relais et du rechargement précédents", async () => {
    const api = new ControllableOrganisationApi();
    let reloads = 0;
    const relay = new RelayTaskLifecycle(api, async () => void (reloads += 1), new SerialQueue());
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

  it("un relais en échec ne bloque pas la file", async () => {
    const api = new ControllableOrganisationApi();
    const relay = new RelayTaskLifecycle(api, async () => {}, new SerialQueue());
    const first = relay.relay(startedFixture("t1"));
    const second = relay.relay(completedFixture("t1"));
    await flush();
    api.failRelay(0, { kind: "unavailable" });
    expect(await first).toBe("failed");
    await flush();
    api.settleRelay(1);
    expect(await second).toBe("applied");
  });

  it("traite comme un échec un adapter qui lève (la file continue)", async () => {
    const api = new FakeOrganisationApi();
    api.relayLifecycleEvent = () => Promise.reject(new Error("réseau"));
    const relay = new RelayTaskLifecycle(api, async () => {}, new SerialQueue());
    expect(await relay.relay(startedFixture("t1"))).toBe("failed");
  });
});
