import { describe, expect, it } from "vitest";
import {
  approach,
  MAX_FRAME_SECONDS,
  MAX_TRANSITION_SECONDS,
  stepTransition,
  zoomRangeDuringTransition,
  type CameraPose,
} from "./camera-transition";

describe("approach (transition de caméra)", () => {
  it("ne bouge pas sans temps écoulé", () => {
    expect(approach(0, 10, 0)).toBe(0);
  });

  it("se rapproche de l'objectif sans le dépasser", () => {
    const next = approach(0, 10, 0.016);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(10);
    expect(approach(10, 0, 0.016)).toBeLessThan(10);
  });

  it("converge et se cale exactement sur l'objectif", () => {
    let value = 0;
    for (let i = 0; i < 120; i += 1) value = approach(value, 10, 1 / 60);
    expect(value).toBe(10);
  });

  it("est indépendante de la cadence d'images", () => {
    let fine = 0;
    for (let i = 0; i < 30; i += 1) fine = approach(fine, 10, 1 / 60);
    const coarse = approach(approach(0, 10, 1 / 4), 10, 1 / 4);
    expect(fine).toBeCloseTo(coarse, 5);
  });

  it("reste sur l'objectif quand on y est", () => {
    expect(approach(5, 5, 0.5)).toBe(5);
  });
});

const RANGE = { min: 20, max: 160 };
const START: CameraPose = { x: 0, z: 0, zoom: 30 };
const GOAL: CameraPose = { x: 10, z: -4, zoom: 90 };

describe("stepTransition (une image de la transition)", () => {
  it("rapproche la pose de l'objectif sans le dépasser, et n'est pas terminée", () => {
    const step = stepTransition(START, GOAL, RANGE, 1 / 60, 1 / 60);
    expect(step.done).toBe(false);
    expect(step.pose.x).toBeGreaterThan(0);
    expect(step.pose.x).toBeLessThan(10);
    expect(step.pose.zoom).toBeGreaterThan(30);
    expect(step.pose.zoom).toBeLessThan(90);
  });

  it("se termine, exactement sur l'objectif, à force d'images", () => {
    let pose = START;
    let elapsed = 0;
    let done = false;
    for (let i = 0; i < 600 && !done; i += 1) {
      ({ pose, done, elapsed } = stepTransition(pose, GOAL, RANGE, 1 / 60, elapsed));
    }
    expect(done).toBe(true);
    expect(pose).toEqual(GOAL);
  });

  it("borne le zoom visé à la plage courante (zoom hors plage : la transition finit quand même)", () => {
    const goal = { ...GOAL, zoom: 400 };
    let pose = START;
    let elapsed = 0;
    let done = false;
    for (let i = 0; i < 600 && !done; i += 1) {
      ({ pose, done, elapsed } = stepTransition(pose, goal, RANGE, 1 / 60, elapsed));
      expect(pose.zoom).toBeLessThanOrEqual(RANGE.max);
    }
    expect(done).toBe(true);
    expect(pose.zoom).toBe(RANGE.max);
    const low = stepTransition(START, { ...GOAL, zoom: 1 }, RANGE, 10, 10);
    expect(low.pose.zoom).toBe(RANGE.min);
  });

  it("la plage peut se resserrer en cours de route (fenêtre redimensionnée) : l'objectif suit", () => {
    const first = stepTransition(START, GOAL, RANGE, 1 / 60, 1 / 60);
    const narrowed = { min: 20, max: 60 };
    let pose = first.pose;
    let elapsed = first.elapsed;
    let done = false;
    for (let i = 0; i < 600 && !done; i += 1) {
      ({ pose, done, elapsed } = stepTransition(pose, GOAL, narrowed, 1 / 60, elapsed));
    }
    expect(done).toBe(true);
    expect(pose.zoom).toBe(60);
  });

  it("s'arrête quand la pose ne bouge plus alors que du temps s'est écoulé (zoom bloqué ailleurs)", () => {
    const stuck = stepTransition(START, START, RANGE, 1 / 60, 1 / 60);
    expect(stuck.done).toBe(true);
  });

  it("s'arrête après la durée maximale de sécurité, calée sur l'objectif borné", () => {
    const step = stepTransition(START, GOAL, RANGE, 1 / 60, MAX_TRANSITION_SECONDS + 0.01);
    expect(step.done).toBe(true);
    expect(step.pose).toEqual(GOAL);
    const clamped = stepTransition(
      START,
      { ...GOAL, zoom: 999 },
      RANGE,
      1 / 60,
      MAX_TRANSITION_SECONDS,
    );
    expect(clamped.pose.zoom).toBe(RANGE.max);
  });

  it("compte le temps réel écoulé : la durée maximale tient même sur des images lentes (4 ips)", () => {
    const far = { x: 1000, z: 1000, zoom: 90 };
    const frame = 0.25;
    let pose = START;
    let elapsed = 0;
    let done = false;
    let real = 0;
    for (let i = 0; i < 100 && !done; i += 1) {
      ({ pose, done, elapsed } = stepTransition(pose, far, RANGE, frame, elapsed));
      real += frame;
    }
    expect(done).toBe(true);
    expect(real).toBeGreaterThanOrEqual(MAX_TRANSITION_SECONDS);
    expect(real).toBeLessThanOrEqual(MAX_TRANSITION_SECONDS + frame);
    expect(pose.x).toBe(far.x);
  });

  it("cumule le delta brut dans `elapsed`, mais borne le pas de lissage d'une image trop longue", () => {
    const slow = stepTransition(START, GOAL, RANGE, 1.4, 0);
    expect(slow.elapsed).toBe(1.4);
    const bounded = stepTransition(START, GOAL, RANGE, MAX_FRAME_SECONDS, 0);
    expect(slow.pose.x).toBeCloseTo(bounded.pose.x, 9);
  });

  it("ne se déclare pas terminée sur une image de durée nulle", () => {
    expect(stepTransition(START, GOAL, RANGE, 0, 0).done).toBe(false);
  });
});

describe("zoomRangeDuringTransition", () => {
  it("garde la plage la plus large des deux cadrages (pas de saut de zoom au changement de cadrage)", () => {
    expect(zoomRangeDuringTransition({ min: 8, max: 160 }, { min: 20, max: 140 })).toEqual({
      min: 8,
      max: 160,
    });
    expect(zoomRangeDuringTransition({ min: 20, max: 140 }, { min: 8, max: 160 })).toEqual({
      min: 8,
      max: 160,
    });
  });
});
