import { describe, expect, it } from "vitest";
import {
  CEO_GESTURE_DURATION_MS,
  IDLE_CEO_STAGE,
  ceoBubbleText,
  computeCeoPose,
  createCeoPose,
  findGestureTarget,
  headingToward,
  reduceCeoStage,
  type CeoStage,
} from "./ceo-stage";
import { computeFloorPlan } from "./floor-plan";

describe("machine d'états du CEO : idle → réfléchit → confie → idle", () => {
  it("repos au départ", () => {
    expect(IDLE_CEO_STAGE).toEqual({ mode: "idle" });
  });

  it("réfléchit quand une décision commence", () => {
    expect(reduceCeoStage(IDLE_CEO_STAGE, { type: "thinking-started" })).toEqual({
      mode: "thinking",
    });
  });

  it("confie à l'agent choisi quand la décision tombe, puis revient au repos", () => {
    const thinking: CeoStage = { mode: "thinking" };
    const delegating = reduceCeoStage(thinking, { type: "decided", agentId: "camille" });
    expect(delegating).toEqual({ mode: "delegating", agentId: "camille" });
    expect(reduceCeoStage(delegating, { type: "gesture-ended" })).toEqual({ mode: "idle" });
  });

  it("une décision sans réflexion observée (confiée directement) joue aussi le geste", () => {
    expect(reduceCeoStage(IDLE_CEO_STAGE, { type: "decided", agentId: "a" })).toEqual({
      mode: "delegating",
      agentId: "a",
    });
  });

  it("une nouvelle réflexion interrompt le geste en cours", () => {
    expect(
      reduceCeoStage({ mode: "delegating", agentId: "a" }, { type: "thinking-started" }),
    ).toEqual({ mode: "thinking" });
  });

  it("la réflexion abandonnée (échec, embauche suggérée) ramène au repos", () => {
    expect(reduceCeoStage({ mode: "thinking" }, { type: "thinking-stopped" })).toEqual({
      mode: "idle",
    });
  });

  it("la fin d'une réflexion ne coupe pas un geste, la fin d'un geste ne coupe pas une réflexion", () => {
    const delegating: CeoStage = { mode: "delegating", agentId: "a" };
    expect(reduceCeoStage(delegating, { type: "thinking-stopped" })).toBe(delegating);
    const thinking: CeoStage = { mode: "thinking" };
    expect(reduceCeoStage(thinking, { type: "gesture-ended" })).toBe(thinking);
    expect(reduceCeoStage(IDLE_CEO_STAGE, { type: "gesture-ended" })).toBe(IDLE_CEO_STAGE);
  });

  it("le geste dure quelques secondes", () => {
    expect(CEO_GESTURE_DURATION_MS).toBeGreaterThanOrEqual(2000);
    expect(CEO_GESTURE_DURATION_MS).toBeLessThanOrEqual(5000);
  });
});

describe("bulle du CEO", () => {
  it("« Le CEO réfléchit… » pendant la réflexion, rien au repos", () => {
    expect(ceoBubbleText({ mode: "thinking" })).toBe("Le CEO réfléchit…");
    expect(ceoBubbleText({ mode: "delegating", agentId: "a" })).toBe("Tâche confiée !");
    expect(ceoBubbleText(IDLE_CEO_STAGE)).toBeNull();
  });
});

describe("direction du geste vers le bureau de l'agent choisi", () => {
  // Avant du personnage = -Z local ; rotationY = 0 regarde vers -Z (le fond).
  it("0 vers -Z (le fond), π vers +Z", () => {
    const from = { x: 0, z: 0 };
    expect(headingToward(from, { x: 0, z: -5 })).toBeCloseTo(0);
    expect(Math.abs(headingToward(from, { x: 0, z: 5 }))).toBeCloseTo(Math.PI);
  });

  it("vers +X : -π/2 ; vers -X : +π/2 (sens de Three)", () => {
    const from = { x: 1, z: 1 };
    expect(headingToward(from, { x: 6, z: 1 })).toBeCloseTo(-Math.PI / 2);
    expect(headingToward(from, { x: -4, z: 1 })).toBeCloseTo(Math.PI / 2);
  });

  it("est cohérent avec la rotation d'un point local -Z (celle de toWorld)", () => {
    const from = { x: 2, z: -3 };
    const to = { x: 7, z: 4 };
    const heading = headingToward(from, to);
    const forward = { x: -Math.sin(heading), z: -Math.cos(heading) };
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    expect(forward.x).toBeCloseTo((to.x - from.x) / length);
    expect(forward.z).toBeCloseTo((to.z - from.z) / length);
  });

  it("trouve le poste de l'agent choisi, quelle que soit sa pièce", () => {
    const plan = computeFloorPlan([
      {
        id: "a",
        name: "A",
        seats: 3,
        slot: { x: 0, y: 0 },
        ambiance: "light_wood",
        occupants: [{ id: "camille", color: "#fff" }],
      },
    ]);
    const station = plan.rooms[0]!.workstations[0]!;
    expect(findGestureTarget(plan, "camille")).toEqual(station.position);
    expect(findGestureTarget(plan, "inconnu")).toBeNull();
  });
});

describe("pose du CEO (fonction pure, sans allocation par image)", () => {
  it("au repos : bras sur le bureau, tête droite, sans document", () => {
    const pose = computeCeoPose(createCeoPose(), { mode: "idle" }, 3, 1.2);
    expect(pose).toMatchObject({
      yaw: 0,
      headPitch: 0,
      armLeftPitch: 0,
      armRightPitch: 0,
      paper: false,
    });
  });

  it("réfléchit : lit un document, la tête baissée et les deux bras relevés", () => {
    const pose = computeCeoPose(createCeoPose(), { mode: "thinking" }, 1, 1.2);
    expect(pose.paper).toBe(true);
    expect(pose.headPitch).toBeGreaterThan(0.2);
    expect(pose.armLeftPitch).toBeGreaterThan(0.3);
    expect(pose.armRightPitch).toBeGreaterThan(0.3);
    expect(pose.yaw).toBe(0);
  });

  it("confie : pivote vers le bureau choisi (progressivement) et tend le bras droit", () => {
    const stage: CeoStage = { mode: "delegating", agentId: "a" };
    const start = computeCeoPose(createCeoPose(), stage, 0, 1.2);
    expect(start.yaw).toBeCloseTo(0);
    const settled = computeCeoPose(createCeoPose(), stage, 1, 1.2);
    expect(settled.yaw).toBeCloseTo(1.2);
    expect(settled.armRightPitch).toBeGreaterThan(0.2);
    expect(settled.armLeftPitch).toBe(0);
    expect(settled.paper).toBe(false);
    const half = computeCeoPose(createCeoPose(), stage, 0.2, 1.2);
    expect(half.yaw).toBeGreaterThan(0);
    expect(half.yaw).toBeLessThan(1.2);
  });

  it("réécrit l'objet reçu (aucune allocation)", () => {
    const out = createCeoPose();
    expect(computeCeoPose(out, { mode: "thinking" }, 0.5, 0)).toBe(out);
  });

  it("les trois états ont des poses distinctes", () => {
    const poses = [
      computeCeoPose(createCeoPose(), { mode: "idle" }, 1, 1),
      computeCeoPose(createCeoPose(), { mode: "thinking" }, 1, 1),
      computeCeoPose(createCeoPose(), { mode: "delegating", agentId: "a" }, 1, 1),
    ].map((p) => JSON.stringify(p));
    expect(new Set(poses).size).toBe(3);
  });
});
