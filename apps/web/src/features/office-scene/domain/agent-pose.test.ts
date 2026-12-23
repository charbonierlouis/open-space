import { describe, expect, it } from "vitest";
import type { AgentActivity } from "@open-space/shared/domain";
import {
  BLEND_SECONDS,
  advancePose,
  computeAgentPose,
  createAgentPose,
  createPoseMachine,
  poseFrozenSeconds,
  poseKindFor,
  poseNeedsFrames,
  type PoseKind,
} from "./agent-pose";

const ACTIVITIES: AgentActivity[] = [
  "idle",
  "thinking",
  "reading",
  "editing",
  "running_command",
  "waiting_permission",
  "done",
  "error",
];

describe("poseKindFor : AgentActivity → pose", () => {
  it("associe l'activité à la pose attendue (issue #8)", () => {
    expect(poseKindFor("editing")).toBe("typing");
    expect(poseKindFor("reading")).toBe("reading");
    expect(poseKindFor("running_command")).toBe("terminal");
    expect(poseKindFor("thinking")).toBe("thinking");
    expect(poseKindFor("waiting_permission")).toBe("hand-raised");
    expect(poseKindFor("done")).toBe("done");
    expect(poseKindFor("error")).toBe("error");
    expect(poseKindFor("idle")).toBe("rest");
  });

  it("une activité inconnue (agent sans tâche) est au repos", () => {
    expect(poseKindFor(undefined)).toBe("rest");
  });

  it("chacune des 8 activités a une pose distincte, lisible d'un coup d'œil", () => {
    expect(new Set(ACTIVITIES.map((activity) => poseKindFor(activity))).size).toBe(
      ACTIVITIES.length,
    );
  });
});

describe("computeAgentPose : angles et accessoires de chaque pose", () => {
  const pose = createAgentPose();
  const at = (kind: PoseKind, seconds = 1) => ({ ...computeAgentPose(pose, kind, seconds) });

  it("repos : bras sur le bureau, tête droite, aucun accessoire", () => {
    expect(at("rest")).toEqual({
      headPitch: 0,
      headYaw: 0,
      armLeftPitch: 0,
      armRightPitch: 0,
      legLeftPitch: 0,
      legRightPitch: 0,
      standing: false,
      folder: false,
      terminal: false,
      thoughts: false,
      cup: false,
    });
  });

  it("tape au clavier : les bras alternent, la tête est penchée vers l'écran", () => {
    const early = at("typing", 0.05);
    const later = at("typing", 0.2);
    expect(early.armLeftPitch).not.toBeCloseTo(later.armLeftPitch);
    // Un bras monte quand l'autre descend.
    expect(Math.sign(early.armLeftPitch - 0.05)).toBe(-Math.sign(early.armRightPitch - 0.05));
    expect(early.headPitch).toBeGreaterThan(0);
  });

  it("terminal : frappe plus vive que le clavier, avec la fenêtre de terminal", () => {
    expect(at("terminal").terminal).toBe(true);
    expect(at("typing").terminal).toBe(false);
  });

  it("consulte un dossier : tête baissée, deux bras levés tenant le dossier", () => {
    const reading = at("reading");
    expect(reading.folder).toBe(true);
    expect(reading.headPitch).toBeGreaterThan(0.3);
    expect(reading.armLeftPitch).toBeGreaterThan(0.4);
    expect(reading.armRightPitch).toBeGreaterThan(0.4);
  });

  it("réfléchit : main au menton, regard relevé, bulle de pensée", () => {
    const thinking = at("thinking");
    expect(thinking.thoughts).toBe(true);
    expect(thinking.armRightPitch).toBeGreaterThan(1);
    expect(thinking.headPitch).toBeLessThanOrEqual(0);
  });

  it("attend l'accord : lève la main bien au-dessus de la tête et l'agite", () => {
    const early = at("hand-raised", 0.1);
    const later = at("hand-raised", 0.3);
    expect(early.armRightPitch).toBeGreaterThan(2.3);
    expect(early.armRightPitch).not.toBeCloseTo(later.armRightPitch);
    expect(early.armLeftPitch).toBe(0);
  });

  it("terminé : les deux bras levés, figé", () => {
    const done = at("done", 0.1);
    expect(done.armLeftPitch).toBeGreaterThan(2);
    expect(done.armRightPitch).toBeGreaterThan(2);
    expect(at("done", 5)).toEqual(done);
  });

  it("erreur : tête dans la main, penchée, distincte de la réflexion", () => {
    const error = at("error");
    expect(error.headPitch).toBeGreaterThan(0.4);
    expect(error.thoughts).toBe(false);
    expect(error).not.toEqual(at("thinking"));
  });

  it("réécrit l'objet reçu sans en allouer un autre", () => {
    const out = createAgentPose();
    expect(computeAgentPose(out, "reading", 0)).toBe(out);
  });
});

describe("poseNeedsFrames : seules les poses animées demandent des images (frameloop « demand »)", () => {
  it("repos, lecture, réflexion, terminé, erreur : figés une fois la transition finie", () => {
    for (const kind of ["rest", "reading", "thinking", "done", "error"] as const) {
      expect(poseNeedsFrames(kind, BLEND_SECONDS + 1), kind).toBe(false);
    }
  });

  it("frappe et main levée : en continu", () => {
    for (const kind of ["typing", "terminal", "hand-raised"] as const) {
      expect(poseNeedsFrames(kind, BLEND_SECONDS + 100), kind).toBe(true);
    }
  });

  it("toute pose demande des images le temps de la transition", () => {
    expect(poseNeedsFrames("rest", 0)).toBe(true);
    expect(poseNeedsFrames("reading", BLEND_SECONDS / 2)).toBe(true);
  });
});

describe("poseFrozenSeconds : « moins de mouvement »", () => {
  it("fige les poses animées sur un instant lisible (main bien levée, bras posés sur le clavier)", () => {
    const pose = createAgentPose();
    expect(
      computeAgentPose(pose, "hand-raised", poseFrozenSeconds("hand-raised")).armRightPitch,
    ).toBeGreaterThan(2.3);
  });
});

describe("advancePose : transitions en temps réel quand l'activité change", () => {
  const settle = (machine: ReturnType<typeof createPoseMachine>, kind: PoseKind, now: number) => {
    const out = createAgentPose();
    return { ...advancePose(machine, kind, now, out) };
  };

  it("part du repos : la première pose est posée directement, sans glissement depuis le néant", () => {
    const machine = createPoseMachine("reading", 0);
    const reading = settle(machine, "reading", 0);
    expect(reading).toEqual({ ...computeAgentPose(createAgentPose(), "reading", 0) });
  });

  it("à l'instant du changement, la pose est encore l'ancienne ; à la fin de la fusion, c'est la nouvelle", () => {
    const machine = createPoseMachine("reading", 0);
    const before = settle(machine, "reading", 10);
    const start = settle(machine, "hand-raised", 10);
    expect(start.armRightPitch).toBeCloseTo(before.armRightPitch);
    const end = settle(machine, "hand-raised", 10 + BLEND_SECONDS);
    const target = computeAgentPose(createAgentPose(), "hand-raised", BLEND_SECONDS);
    expect(end.armRightPitch).toBeCloseTo(target.armRightPitch);
  });

  it("entre les deux, l'angle est intermédiaire (mouvement continu, pas de saut)", () => {
    const machine = createPoseMachine("rest", 0);
    settle(machine, "rest", 5);
    settle(machine, "done", 5);
    const middle = settle(machine, "done", 5 + BLEND_SECONDS / 2);
    const target = computeAgentPose(createAgentPose(), "done", BLEND_SECONDS / 2);
    expect(middle.armLeftPitch).toBeGreaterThan(0);
    expect(middle.armLeftPitch).toBeLessThan(target.armLeftPitch);
  });

  it("les accessoires de la nouvelle pose apparaissent et ceux de l'ancienne disparaissent", () => {
    const machine = createPoseMachine("reading", 0);
    expect(settle(machine, "reading", 1).folder).toBe(true);
    settle(machine, "typing", 2);
    expect(settle(machine, "typing", 2 + BLEND_SECONDS).folder).toBe(false);
  });

  it("une activité qui change pendant la fusion repart de la pose affichée, sans saut", () => {
    const machine = createPoseMachine("rest", 0);
    settle(machine, "rest", 5);
    settle(machine, "done", 5);
    const half = settle(machine, "done", 5 + BLEND_SECONDS / 2);
    expect(half.armLeftPitch).toBeGreaterThan(0);
    const switched = settle(machine, "error", 5 + BLEND_SECONDS / 2);
    expect(switched.armLeftPitch).toBeCloseTo(half.armLeftPitch);
    expect(switched.headPitch).toBeCloseTo(half.headPitch);
  });

  it("mouvement réduit : la pose cible est posée aussitôt, figée", () => {
    const machine = createPoseMachine("rest", 0);
    const out = createAgentPose();
    advancePose(machine, "reading", 3, out, { reducedMotion: true });
    expect({ ...out }).toEqual({ ...computeAgentPose(createAgentPose(), "reading", 0) });
    advancePose(machine, "hand-raised", 4, out, { reducedMotion: true });
    expect({ ...out }).toEqual({
      ...computeAgentPose(createAgentPose(), "hand-raised", poseFrozenSeconds("hand-raised")),
    });
  });

  it("indique quand la pose est stable (plus d'image à demander)", () => {
    const machine = createPoseMachine("reading", 0);
    const out = createAgentPose();
    advancePose(machine, "reading", 100, out);
    expect(machine.kind).toBe("reading");
    advancePose(machine, "done", 101, out);
    expect(machine.since).toBe(101);
    expect(poseNeedsFrames(machine.kind, 101 + BLEND_SECONDS + 0.1 - machine.since)).toBe(false);
  });
});

describe("en pause (maquette, #391) : la donnée de la pastille", () => {
  it("mains derrière la tête, figé, quand l'agent est en pause", () => {
    expect(poseKindFor("idle", true)).toBe("paused");
    expect(poseKindFor(undefined, true)).toBe("paused");
    const pose = computeAgentPose(createAgentPose(), "paused", 0);
    expect(pose.armLeftPitch).toBeGreaterThan(2);
    expect(pose.armRightPitch).toBeGreaterThan(2);
    expect(pose.headPitch).toBeLessThan(0);
    expect(poseNeedsFrames("paused", BLEND_SECONDS)).toBe(false);
  });

  it("une erreur ou une demande d'accord passent avant la pause, comme sur la pastille", () => {
    expect(poseKindFor("error", true)).toBe("error");
    expect(poseKindFor("waiting_permission", true)).toBe("hand-raised");
  });
});
