import { beforeEach, describe, expect, it } from "vitest";
import { ControllableOrganisationApi } from "../../../testing/controllable-organisation-api";
import { FakeOrganisationApi } from "../../../testing/fake-organisation-api";
import { FakeTaskExecutionLink } from "../../../testing/fake-task-execution-link";
import { flush } from "../../../testing/flush";
import { ManualScheduler } from "../../../testing/manual-scheduler";
import { assignmentFixture } from "../../../testing/organisation-fixtures";
import { DispatchTasks } from "./dispatch-tasks";
import { SerialQueue } from "./serial-queue";
import { DISPATCH_POLL_MS, MAX_DISPATCH_CAPACITY } from "./task-execution";

describe("DispatchTasks", () => {
  let api: FakeOrganisationApi;
  let link: FakeTaskExecutionLink;
  let scheduler: ManualScheduler;
  let dispatch: DispatchTasks;

  beforeEach(() => {
    api = new FakeOrganisationApi();
    link = new FakeTaskExecutionLink();
    scheduler = new ManualScheduler();
    dispatch = new DispatchTasks(api, link, scheduler, new SerialQueue());
  });

  it("ne répartit rien tant qu'aucun snapshot n'a ouvert la répartition", async () => {
    api.assignable = [assignmentFixture("t1")];
    await dispatch.request();
    expect(api.claimRequests).toEqual([]);
    expect(link.launched).toEqual([]);
  });

  it("réserve avec la capacité du snapshot puis lance chaque affectation", async () => {
    api.assignable = [assignmentFixture("t1"), assignmentFixture("t2")];
    dispatch.open(3);
    await dispatch.request();
    expect(api.claimRequests).toEqual([3]);
    expect(link.launched.map((a) => a.taskId)).toEqual(["t1", "t2"]);
  });

  it("fait connaître la capacité de l'ordinateur, plafonnée, et son oubli à la fermeture (#412)", () => {
    const seen: (number | null)[] = [];
    const stop = dispatch.onCapacityChange(() => seen.push(dispatch.announcedCapacity()));
    expect(dispatch.announcedCapacity()).toBeNull();
    dispatch.open(3);
    dispatch.open(3);
    dispatch.open(1_000);
    dispatch.close();
    expect(seen).toEqual([3, MAX_DISPATCH_CAPACITY, null]);
    stop();
    dispatch.open(5);
    expect(seen).toHaveLength(3);
  });

  it("ne fait plus rien après close() (ordinateur déconnecté)", async () => {
    api.assignable = [assignmentFixture("t1")];
    dispatch.open(3);
    dispatch.close();
    await dispatch.request();
    expect(api.claimRequests).toEqual([]);
  });

  it("si le lancement est refusé (déconnecté), n'en fait pas plus : la réservation expirera côté serveur", async () => {
    api.assignable = [assignmentFixture("t1"), assignmentFixture("t2")];
    link.linked = false;
    dispatch.open(3);
    await dispatch.request();
    expect(link.launched).toEqual([]);
    expect(api.claimRequests).toHaveLength(1);
  });

  it("un refus de réservation n'envoie rien ; la nouvelle tentative a lieu au passage périodique suivant", async () => {
    api.assignable = [assignmentFixture("t1")];
    api.claimFailure = { kind: "unavailable" };
    dispatch.open(3);
    await dispatch.request();
    expect(link.launched).toEqual([]);
    api.claimFailure = null;
    scheduler.advance(DISPATCH_POLL_MS);
    await flush();
    expect(link.launched.map((a) => a.taskId)).toEqual(["t1"]);
  });

  it("passe périodiquement tant que la répartition est ouverte, et plus après close()", async () => {
    dispatch.open(2);
    scheduler.advance(DISPATCH_POLL_MS);
    await flush();
    scheduler.advance(DISPATCH_POLL_MS);
    await flush();
    expect(api.claimRequests).toEqual([2, 2]);
    dispatch.close();
    scheduler.advance(DISPATCH_POLL_MS * 3);
    await flush();
    expect(api.claimRequests).toHaveLength(2);
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("rouvrir remplace le passage périodique (un seul à la fois) et la capacité", async () => {
    dispatch.open(2);
    dispatch.open(5);
    expect(scheduler.pendingDelays).toEqual([DISPATCH_POLL_MS]);
    await dispatch.request();
    expect(api.claimRequests).toEqual([5]);
  });

  it("une seule exécution à la fois ; les demandes reçues pendant l'exécution provoquent une seule relance", async () => {
    const controllable = new ControllableOrganisationApi();
    const gated = new DispatchTasks(controllable, link, scheduler, new SerialQueue());
    gated.open(3);
    const first = gated.request();
    const second = gated.request();
    const third = gated.request();
    await flush();
    expect(controllable.claimCount).toBe(1);
    controllable.settleClaim(0, [assignmentFixture("t1")]);
    await flush();
    expect(controllable.claimCount).toBe(2);
    expect(link.launched.map((a) => a.taskId)).toEqual(["t1"]);
    controllable.settleClaim(1, []);
    await Promise.all([first, second, third]);
    expect(controllable.claimCount).toBe(2);
  });

  it("deux onglets partageant le même serveur : une seule réservation, donc un seul lancement", async () => {
    const otherLink = new FakeTaskExecutionLink();
    const other = new DispatchTasks(api, otherLink, new ManualScheduler(), new SerialQueue());
    api.assignable = [assignmentFixture("t1")];
    dispatch.open(3);
    other.open(3);
    await Promise.all([dispatch.request(), other.request()]);
    expect(link.launched.length + otherLink.launched.length).toBe(1);
  });

  it("à la reconnexion, rien n'est renvoyé : la réservation a déjà été consommée", async () => {
    api.assignable = [assignmentFixture("t1")];
    dispatch.open(3);
    await dispatch.request();
    dispatch.close();
    dispatch.open(3);
    await dispatch.request();
    expect(link.launched.map((a) => a.taskId)).toEqual(["t1"]);
  });

  it("une panne inattendue de l'adapter ne bloque pas les demandes suivantes", async () => {
    const failing = new FakeOrganisationApi();
    let calls = 0;
    failing.claimTasks = () => {
      calls += 1;
      return Promise.reject(new Error("réseau"));
    };
    const d = new DispatchTasks(failing, link, scheduler, new SerialQueue());
    d.open(3);
    await d.request();
    await d.request();
    expect(calls).toBe(2);
  });

  it("plafonne la capacité annoncée à MAX_DISPATCH_CAPACITY (64)", async () => {
    expect(MAX_DISPATCH_CAPACITY).toBe(64);
    dispatch.open(500);
    await dispatch.request();
    expect(api.claimRequests).toEqual([64]);
  });

  it("n'agit pas tant qu'un relais est en attente dans la file série (même sur le passage périodique)", async () => {
    const queue = new SerialQueue();
    const gated = new DispatchTasks(api, link, scheduler, queue);
    api.assignable = [assignmentFixture("t1")];
    let release!: () => void;
    const blocker = queue.run(() => new Promise<void>((resolve) => (release = resolve)));
    gated.open(3);
    const requested = gated.request();
    await flush();
    expect(api.claimRequests).toEqual([]);
    release();
    await blocker;
    await requested;
    expect(api.claimRequests).toEqual([3]);
  });

  it("une réservation déjà en file n'est pas faite si la répartition est fermée entre-temps", async () => {
    const queue = new SerialQueue();
    const gated = new DispatchTasks(api, link, scheduler, queue);
    let release!: () => void;
    const blocker = queue.run(() => new Promise<void>((resolve) => (release = resolve)));
    gated.open(3);
    const requested = gated.request();
    await flush();
    gated.close();
    release();
    await blocker;
    await requested;
    expect(api.claimRequests).toEqual([]);
    expect(link.launched).toEqual([]);
  });
  describe("pause de l'utilisation de Claude (#15)", () => {
    it("ne confie plus aucune tâche pendant la pause : rien n'est même réservé", async () => {
      const gated = new DispatchTasks(api, link, scheduler, new SerialQueue(), {
        isPaused: () => true,
      });
      api.assignable = [assignmentFixture("t1")];
      gated.open(3);
      await gated.request();
      expect(api.claimRequests).toEqual([]);
      expect(link.launched).toEqual([]);
    });

    it("reprend seule à la remise à zéro : le passage suivant réserve et lance", async () => {
      let paused = true;
      const gated = new DispatchTasks(api, link, scheduler, new SerialQueue(), {
        isPaused: () => paused,
      });
      api.assignable = [assignmentFixture("t1")];
      gated.open(3);
      await gated.request();
      paused = false;
      scheduler.advance(DISPATCH_POLL_MS);
      await flush();
      expect(link.launched.map((a) => a.taskId)).toEqual(["t1"]);
    });

    it("sans pause, le comportement est inchangé", async () => {
      api.assignable = [assignmentFixture("t1")];
      dispatch.open(3);
      await dispatch.request();
      expect(link.launched).toHaveLength(1);
    });
  });
});
