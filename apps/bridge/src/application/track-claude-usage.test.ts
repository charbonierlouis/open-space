import type { ClaudeUsage } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { FakeClaudeUsageSource } from "../testing/fake-claude-usage-source";
import { FakeClock } from "../testing/fake-clock";
import { FakeLogger } from "../testing/fake-logger";
import { ManualScheduler } from "../testing/manual-scheduler";
import { RecordingEventPublisher } from "../testing/recording-event-publisher";
import { TrackClaudeUsage } from "./track-claude-usage";

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const MINUTE = 60_000;

function setup(withSource = true) {
  const publisher = new RecordingEventPublisher();
  const clock = new FakeClock(NOW);
  const scheduler = new ManualScheduler();
  const logger = new FakeLogger();
  const source = new FakeClaudeUsageSource();
  const usage = new TrackClaudeUsage({
    publisher,
    clock,
    scheduler,
    logger,
    ...(withSource ? { source } : {}),
  });
  const published = () => publisher.ofKind("ClaudeUsageChanged").map((e) => e.usage);
  return { usage, publisher, clock, scheduler, logger, source, published };
}

const session = (utilization: number, resetsInMs = HOUR) =>
  ({ limit: "five_hour", utilization, resetsAt: (NOW + resetsInMs) / 1000 }) as const;

describe("TrackClaudeUsage : observation (#15)", () => {
  it("part de « inconnu », sans rien publier", () => {
    const { usage, publisher } = setup();
    expect(usage.current).toEqual({ status: "unknown" });
    expect(publisher.events).toEqual([]);
  });

  it("publie l'utilisation à chaque changement réel", () => {
    const { usage, published } = setup();
    usage.observe([session(0.5)]);
    expect(published()).toEqual([
      {
        status: "available",
        observedAt: NOW,
        session: { percent: 50, resetsAt: NOW + HOUR, level: "normal" },
      },
    ]);
  });

  it("ne publie pas une observation identique (observedAt seul change)", () => {
    const { usage, clock, published } = setup();
    usage.observe([session(0.5)]);
    clock.advance(1000);
    usage.observe([session(0.5)]);
    expect(published()).toHaveLength(1);
    expect(usage.current).toMatchObject({ observedAt: NOW + 1000 });
  });

  it("une observation sans lecture exploitable ne publie rien", () => {
    const { usage, publisher } = setup();
    usage.observe([]);
    expect(publisher.events).toEqual([]);
  });

  it("markUnavailable : publie « indisponible » une seule fois", () => {
    const { usage, published } = setup();
    usage.markUnavailable();
    usage.markUnavailable();
    expect(published()).toEqual([{ status: "unavailable" }]);
  });
});

describe("TrackClaudeUsage : minuterie de remise à zéro (#15)", () => {
  it("arme une seule minuterie à la prochaine remise à zéro, remplacée à chaque observation", () => {
    const { usage, scheduler } = setup();
    usage.observe([session(0.5, HOUR)]);
    usage.observe([session(0.6, 2 * HOUR)]);
    expect(scheduler.pendingDelays).toEqual([2 * HOUR]);
  });

  it("à l'échéance : diffuse la remise à zéro (0 %, normale)", () => {
    const { usage, clock, scheduler, published } = setup(false);
    usage.observe([{ limit: "five_hour", status: "rejected", resetsAt: (NOW + HOUR) / 1000 }]);
    clock.advance(HOUR);
    scheduler.fireAll();
    expect(published().at(-1)).toEqual({
      status: "available",
      observedAt: NOW,
      session: { percent: 0, level: "normal" },
    });
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("minuterie déclenchée un peu tôt : se réarme pour le temps restant", () => {
    const { usage, clock, scheduler, published } = setup(false);
    usage.observe([session(0.9, HOUR)]);
    clock.advance(HOUR - 2);
    scheduler.fireAll();
    expect(published()).toHaveLength(1);
    expect(scheduler.pendingDelays).toEqual([2]);
  });

  it("stop : annule la minuterie", () => {
    const { usage, scheduler } = setup();
    usage.observe([session(0.5)]);
    usage.stop();
    expect(scheduler.pendingDelays).toEqual([]);
  });

  it("après la remise à zéro, relit l'utilisation (même dans la période minimale)", async () => {
    const { usage, clock, scheduler, source } = setup();
    source.next = { kind: "readings", readings: [{ limit: "five_hour", utilization: 0.02 }] };
    usage.observe([session(1, HOUR)]);
    clock.advance(HOUR);
    scheduler.fireAll();
    await Promise.resolve();
    expect(source.reads).toBe(1);
  });
});

describe("TrackClaudeUsage : rejeu à une connexion (#15)", () => {
  it("envoie à la connexion le dernier état connu, « inconnu » sinon, sans rien diffuser", () => {
    const { usage, publisher } = setup(false);
    const connection = new RecordingEventPublisher();
    usage.replayTo(connection);
    expect(connection.events).toEqual([
      { kind: "ClaudeUsageChanged", usage: { status: "unknown" } },
    ]);
    usage.observe([session(0.5)]);
    const later = new RecordingEventPublisher();
    usage.replayTo(later);
    expect(later.ofKind("ClaudeUsageChanged")[0]?.usage).toEqual(usage.current);
    expect(publisher.ofKind("ClaudeUsageChanged")).toHaveLength(1);
  });

  it("une connexion relit l'utilisation (hors période minimale)", async () => {
    const { usage, source } = setup();
    usage.replayTo(new RecordingEventPublisher());
    await Promise.resolve();
    expect(source.reads).toBe(1);
  });
});

describe("TrackClaudeUsage : limite atteinte sans remise à zéro connue (#15)", () => {
  it("chaque coupure est rediffusée (le site doit se remettre en pause), même état identique", () => {
    const { usage, clock, published } = setup(false);
    const cut = [{ limit: "five_hour", status: "rejected" }] as const;
    usage.observe(cut);
    clock.advance(1000);
    usage.observe(cut);
    expect(published()).toHaveLength(2);
    expect(published()[1]).toMatchObject({ observedAt: NOW + 1000 });
  });

  it("un état inchangé avec remise à zéro connue ne se rediffuse toujours pas", () => {
    const { usage, published } = setup(false);
    const cut = [
      { limit: "five_hour", status: "rejected", resetsAt: (NOW + HOUR) / 1000 },
    ] as const;
    usage.observe(cut);
    usage.observe(cut);
    expect(published()).toHaveLength(1);
  });
});

describe("TrackClaudeUsage : source et arrêt (#15)", () => {
  it("« indisponible » de la source n'écrase pas une utilisation observée dans une session", async () => {
    const { usage, source, published } = setup();
    usage.observe([session(0.5)]);
    source.next = { kind: "unavailable" };
    await usage.refresh({ force: true });
    expect(usage.current.status).toBe("available");
    expect(published()).toHaveLength(1);
  });

  it("stop : interrompt la lecture en cours", async () => {
    const { usage, source } = setup();
    source.gate = new Promise(() => {});
    void usage.refresh({ force: true });
    await Promise.resolve();
    usage.stop();
    expect(source.signals[0]?.aborted).toBe(true);
  });
});

describe("TrackClaudeUsage : lecture de l'API /usage (#15)", () => {
  it("applique les lectures de la source", async () => {
    const { usage, source, published } = setup();
    source.next = {
      kind: "readings",
      readings: [{ limit: "seven_day", utilization: 0.42, resetsAt: (NOW + 24 * HOUR) / 1000 }],
    };
    await usage.refresh();
    expect(published()).toEqual<ClaudeUsage[]>([
      {
        status: "available",
        observedAt: NOW,
        week: { percent: 42, resetsAt: NOW + 24 * HOUR, level: "normal" },
      },
    ]);
  });

  it("source « indisponible » : publie « indisponible »", async () => {
    const { usage, source, published } = setup();
    source.next = { kind: "unavailable" };
    await usage.refresh();
    expect(published()).toEqual([{ status: "unavailable" }]);
  });

  it("échec de la source : rien appris, journalisé sans détail, jamais d'exception", async () => {
    const { usage, source, publisher, logger } = setup();
    source.next = new Error("secret@example.com");
    await expect(usage.refresh()).resolves.toBeUndefined();
    expect(publisher.events).toEqual([]);
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0]).not.toContain("secret");
  });

  it("anti-rafale : pas de nouvelle lecture avant la période minimale, sauf remise à zéro", async () => {
    const { usage, source, clock } = setup();
    await usage.refresh();
    await usage.refresh();
    expect(source.reads).toBe(1);
    clock.advance(10 * MINUTE);
    await usage.refresh();
    expect(source.reads).toBe(2);
  });

  it("anti-rafale aussi après un échec", async () => {
    const { usage, source } = setup();
    source.next = new Error("x");
    await usage.refresh();
    await usage.refresh();
    expect(source.reads).toBe(1);
  });

  it("une seule lecture à la fois", async () => {
    const { usage, source } = setup();
    let open!: () => void;
    source.gate = new Promise((resolve) => (open = resolve));
    const first = usage.refresh({ force: true });
    const second = usage.refresh({ force: true });
    open();
    await Promise.all([first, second]);
    expect(source.reads).toBe(1);
  });

  it("sans source : ne fait rien", async () => {
    const { usage, publisher } = setup(false);
    await usage.refresh();
    expect(publisher.events).toEqual([]);
  });
});
