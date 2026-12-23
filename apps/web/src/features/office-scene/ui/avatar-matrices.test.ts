import { describe, expect, it } from "vitest";
import { Group, Mesh, Object3D } from "three";
import { createAgentPose, computeAgentPose, type AgentPose } from "../domain/agent-pose";
import type { PlacedCharacter } from "../domain/characters";
import { layoutAvatars, partVisible, writePartMatrix } from "./avatar-matrices";
import {
  AGENT_HIPS,
  AGENT_NECK,
  AGENT_SHOULDERS,
  avatarPartsOf,
  type AvatarPart,
} from "./character-primitives";

const character = (id: string, x = 4, z = 5, rotationY = 0.7): PlacedCharacter => ({
  agentId: id,
  color: "#e11d48",
  hairColor: "#2b1d14",
  skinColor: "#f2c9a0",
  accessory: "glasses",
  hairStyle: "short",
  pivot: { x, y: 0.54, z },
  rotationY,
});

/** Référence : la hiérarchie d'objets d'un avatar groupé (celle d'avant l'instanciation). */
function reference(c: PlacedCharacter, part: AvatarPart, pose: AgentPose): Float32Array {
  const root = new Group();
  root.position.set(c.pivot.x, c.pivot.y, c.pivot.z);
  root.rotation.set(0, c.rotationY, 0);
  let parent: Object3D = root;
  let base: [number, number, number] = [0, 0, 0];
  if (part.joint !== "fixed") {
    const joint = new Group();
    base =
      part.joint === "head"
        ? AGENT_NECK
        : part.joint === "legLeft" || part.joint === "legRight"
          ? AGENT_HIPS[part.joint === "legLeft" ? "left" : "right"]
          : AGENT_SHOULDERS[part.joint === "armLeft" ? "left" : "right"];
    joint.position.set(...base);
    if (part.joint === "head") joint.rotation.set(-pose.headPitch, pose.headYaw, 0);
    else if (part.joint === "legLeft") joint.rotation.set(pose.legLeftPitch, 0, 0);
    else if (part.joint === "legRight") joint.rotation.set(pose.legRightPitch, 0, 0);
    else
      joint.rotation.set(part.joint === "armLeft" ? pose.armLeftPitch : pose.armRightPitch, 0, 0);
    root.add(joint);
    parent = joint;
  }
  const mesh = new Mesh();
  mesh.position.set(part.offset[0] - base[0], part.offset[1] - base[1], part.offset[2] - base[2]);
  mesh.rotation.set(part.rotation?.x ?? 0, part.rotation?.y ?? 0, 0);
  mesh.scale.set(...part.size);
  parent.add(mesh);
  root.updateMatrixWorld(true);
  return Float32Array.from(mesh.matrixWorld.elements);
}

describe("writePartMatrix : pivot × cap × articulation × pose × pièce", () => {
  const look = {
    color: "#e11d48",
    hairColor: "#111111",
    skinColor: "#f2c9a0",
    accessory: "headset",
    hairStyle: "short",
  } as const;
  const parts = avatarPartsOf(look);
  const poses = (["rest", "typing", "reading", "thinking", "hand-raised", "error"] as const).map(
    (kind) => ({ ...computeAgentPose(createAgentPose(), kind, 0.13) }),
  );

  it("donne la même matrice monde que la hiérarchie d'objets, pour chaque pièce et chaque pose", () => {
    const c = character("a");
    for (const pose of poses) {
      // Une pièce masquée par la pose est écrite à l'échelle nulle (test suivant) : rien à comparer.
      for (const part of parts.filter((candidate) => partVisible(candidate, pose))) {
        const out = new Float32Array(32);
        writePartMatrix(out, 16, c, part, pose);
        const expected = reference(c, part, pose);
        for (let i = 0; i < 16; i++) {
          expect(out[16 + i]!, `${part.part} #${i}`).toBeCloseTo(expected[i]!, 5);
        }
      }
    }
  });

  it("debout : les jambes tendues remplacent les jambes pliées, et suivent la marche", () => {
    const walking = { ...computeAgentPose(createAgentPose(), "walking", 0.2), standing: true };
    const seated = parts.filter((p) => p.stance === "seated");
    const standing = parts.filter((p) => p.stance === "standing");
    expect(seated.length).toBeGreaterThan(0);
    expect(new Set(standing.map((p) => p.joint))).toEqual(new Set(["legLeft", "legRight"]));
    for (const p of seated) {
      expect(partVisible(p, walking)).toBe(false);
      expect(partVisible(p, poses[0]!)).toBe(true);
    }
    const c = character("a");
    for (const p of standing) {
      expect(partVisible(p, walking)).toBe(true);
      expect(partVisible(p, poses[0]!)).toBe(false);
      const out = new Float32Array(16);
      writePartMatrix(out, 0, c, p, walking);
      const expected = reference(c, p, walking);
      for (let i = 0; i < 16; i++) expect(out[i]!, `${p.part} #${i}`).toBeCloseTo(expected[i]!, 5);
    }
  });

  it("n'écrit que dans sa plage de 16 valeurs", () => {
    const out = new Float32Array(48).fill(7);
    writePartMatrix(out, 16, character("a"), parts[0]!, poses[0]!);
    expect(out.slice(0, 16).every((v) => v === 7)).toBe(true);
    expect(out.slice(32).every((v) => v === 7)).toBe(true);
  });

  it("une pièce masquée par la pose est écrite à l'échelle nulle", () => {
    const folder = parts.find((p) => p.prop === "folder")!;
    const rest = poses[0]!;
    expect(partVisible(folder, rest)).toBe(false);
    const out = new Float32Array(16);
    writePartMatrix(out, 0, character("a"), folder, rest);
    for (let i = 0; i < 12; i++) expect(out[i]).toBe(0);
    const reading = { ...computeAgentPose(createAgentPose(), "reading", 0) };
    expect(partVisible(folder, reading)).toBe(true);
  });

  it("les pièces sans accessoire de pose sont toujours visibles", () => {
    for (const part of parts.filter((p) => !p.prop && !p.stance))
      expect(partVisible(part, poses[0]!)).toBe(true);
  });

  it("chaque accessoire n'apparaît que dans sa pose", () => {
    const terminal = parts.find((p) => p.prop === "terminal")!;
    const thought = parts.find((p) => p.prop === "thoughts")!;
    const pose = (kind: Parameters<typeof computeAgentPose>[1]) => ({
      ...computeAgentPose(createAgentPose(), kind, 0),
    });
    expect(partVisible(terminal, pose("terminal"))).toBe(true);
    expect(partVisible(terminal, pose("typing"))).toBe(false);
    expect(partVisible(thought, pose("thinking"))).toBe(true);
    expect(partVisible(thought, pose("reading"))).toBe(false);
  });
});

describe("layoutAvatars : le nombre de groupes (appels de dessin) ne dépend pas du nombre d'agents", () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => character(`a${i}`, i, 2 * i));

  it("1, 20 ou 50 agents : les mêmes groupes (au plus forme × matériau, soit 5)", () => {
    const keys = (n: number) => layoutAvatars(many(n)).map((g) => `${g.shape}:${g.emissive}`);
    expect(keys(1).length).toBeLessThanOrEqual(5);
    expect(keys(20)).toEqual(keys(1));
    expect(keys(50)).toEqual(keys(1));
  });

  it("chaque groupe contient les pièces de tous les agents, dans l'ordre des agents", () => {
    const characters = many(3);
    const groups = layoutAvatars(characters);
    const perCharacter = avatarPartsOf(characters[0]!).length;
    expect(groups.reduce((sum, g) => sum + g.items.length, 0)).toBe(3 * perCharacter);
    for (const group of groups) {
      const owners = group.items.map((item) => item.character);
      expect(owners).toEqual([...owners].sort((a, b) => a - b));
    }
  });

  it("aucun agent : aucun groupe", () => {
    expect(layoutAvatars([])).toEqual([]);
  });
});
