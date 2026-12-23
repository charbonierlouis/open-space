import { describe, expect, it } from "vitest";
import {
  BLEND_SECONDS,
  STRETCH_RAMP_SECONDS,
  advancePose,
  computeAgentPose,
  createAgentPose,
  createPoseMachine,
  poseNeedsFrames,
  shownPoseKind,
  type PoseKind,
} from "./agent-pose";

const pose = (kind: PoseKind, seconds: number) => ({
  ...computeAgentPose(createAgentPose(), kind, seconds),
});

describe("étirement à son poste (#248)", () => {
  it("monte les bras et renverse la tête, puis tient la pose", () => {
    const start = pose("stretch", 0);
    expect(start.armLeftPitch).toBeCloseTo(0);
    expect(start.headPitch).toBeCloseTo(0);
    const middle = pose("stretch", STRETCH_RAMP_SECONDS / 2);
    const held = pose("stretch", STRETCH_RAMP_SECONDS + 1);
    expect(middle.armLeftPitch).toBeGreaterThan(0.5);
    expect(middle.armLeftPitch).toBeLessThan(held.armLeftPitch);
    expect(held.armLeftPitch).toBeGreaterThan(2.2);
    expect(held.armRightPitch).toBeCloseTo(held.armLeftPitch);
    expect(held.headPitch).toBeLessThan(-0.2);
    expect(held.cup || held.folder || held.terminal || held.thoughts).toBe(false);
  });

  it("redescend en douceur vers le repos, puis ne demande plus d'image", () => {
    const machine = createPoseMachine("stretch", 0);
    const out = createAgentPose();
    advancePose(machine, "stretch", 3, out);
    const top = out.armLeftPitch;
    advancePose(machine, "rest", 3, out);
    advancePose(machine, "rest", 3 + BLEND_SECONDS + 0.01, out);
    // Plus lent qu'un changement d'activité : la fusion n'est pas finie.
    expect(machine.blending).toBe(true);
    expect(out.armLeftPitch).toBeGreaterThan(0.1);
    expect(out.armLeftPitch).toBeLessThan(top);
    advancePose(machine, "rest", 3 + STRETCH_RAMP_SECONDS + 0.01, out);
    expect(machine.blending).toBe(false);
    expect(out.armLeftPitch).toBe(0);
    expect(poseNeedsFrames("rest", STRETCH_RAMP_SECONDS)).toBe(false);
  });

  it("une tâche qui arrive enchaîne la pose de travail à la vitesse habituelle", () => {
    const machine = createPoseMachine("stretch", 0);
    const out = createAgentPose();
    advancePose(machine, "stretch", 2, out);
    advancePose(machine, "reading", 2, out);
    advancePose(machine, "reading", 2 + BLEND_SECONDS + 0.01, out);
    expect(machine.blending).toBe(false);
    expect(out.folder).toBe(true);
  });
});

describe("marche, café et discussion (#246, #249)", () => {
  it("la marche alterne bras et jambes, en opposition", () => {
    const step = pose("walking", 0.2);
    expect(step.legLeftPitch).not.toBeCloseTo(0);
    expect(step.legLeftPitch).toBeCloseTo(-step.legRightPitch);
    expect(Math.sign(step.armLeftPitch - step.armRightPitch)).toBe(
      -Math.sign(step.legLeftPitch - step.legRightPitch),
    );
    expect(step.cup).toBe(false);
  });

  it("au café : la tasse en main ; en discussion : pas de tasse ; debout : bras le long du corps", () => {
    expect(pose("sipping", 1).cup).toBe(true);
    expect(pose("sipping", 1).armRightPitch).toBeGreaterThan(0.5);
    expect(pose("chatting", 1).cup).toBe(false);
    expect(pose("standing", 1).armLeftPitch).toBeLessThan(-1);
  });

  it("seules la marche et l'étirement demandent des images : sur place, la pose est figée", () => {
    for (const kind of ["walking", "stretch"] as const) {
      expect(poseNeedsFrames(kind, 60), kind).toBe(true);
    }
    for (const kind of ["sipping", "chatting", "standing"] as const) {
      expect(poseNeedsFrames(kind, 60), kind).toBe(false);
    }
  });

  it("les poses de travail n'utilisent ni la tasse ni les jambes", () => {
    for (const kind of ["rest", "typing", "terminal", "reading", "thinking"] as const) {
      const work = pose(kind, 0.4);
      expect(work.cup, kind).toBe(false);
      expect(work.legLeftPitch, kind).toBe(0);
      expect(work.standing, kind).toBe(false);
    }
  });
});

describe("shownPoseKind : le travail prime sur l'ambiance", () => {
  it("assis au repos : la pose d'ambiance, sinon le repos", () => {
    expect(shownPoseKind("rest", { kind: "stretch", away: false })).toBe("stretch");
    expect(shownPoseKind("rest", null)).toBe("rest");
  });

  it("assis avec une activité ou un indicateur : toujours la pose de travail", () => {
    for (const work of ["typing", "done", "error", "hand-raised"] as const) {
      expect(shownPoseKind(work, { kind: "stretch", away: false })).toBe(work);
    }
  });

  it("loin du poste : il marche, même si une tâche vient d'arriver", () => {
    expect(shownPoseKind("typing", { kind: "walking", away: true })).toBe("walking");
  });
});
