import { describe, expect, it } from "vitest";
import type { PlacedCharacter } from "../domain/characters";
import {
  AGENT_NECK,
  AGENT_SHOULDERS,
  agentAvatarParts,
  isHeadPart,
  armSideOf,
  avatarPartsOf,
  ceoCharacterParts,
} from "./character-primitives";
import { HAIR_STYLES } from "../domain/agent-look";

const character = (overrides: Partial<PlacedCharacter> = {}): PlacedCharacter => ({
  agentId: "a",
  color: "#e11d48",
  hairColor: "#2b1d14",
  skinColor: "#f2c9a0",
  accessory: "none",
  hairStyle: "short",
  pivot: { x: 4, y: 0.54, z: 5 },
  rotationY: 0,
  ...overrides,
});

describe("agentAvatarParts : personnage d'agent animé (#8)", () => {
  const parts = agentAvatarParts(character());
  const named = (part: string) => parts.filter((p) => p.part === part);

  it("tête (sphère) au teint de l'agent, cheveux (demi-sphère), corps à la couleur de l'agent", () => {
    expect(named("head")[0]!.shape).toBe("sphere");
    expect(named("head")[0]!.color).toBe("#f2c9a0");
    expect(named("hair")[0]!.shape).toBe("hemisphere");
    expect(named("hair")[0]!.color).toBe("#2b1d14");
    expect(named("torso")[0]!.color).toBe("#e11d48");
  });

  it("le teint choisi se retrouve sur la tête et les mains", () => {
    const tanned = agentAvatarParts(character({ skinColor: "#8d5a3b" }));
    expect(tanned.find((p) => p.part === "head")!.color).toBe("#8d5a3b");
    expect(tanned.filter((p) => p.part.endsWith("-hand")).every((p) => p.color === "#8d5a3b")).toBe(
      true,
    );
  });

  it("deux bras mobiles (manche et main) pour animer chacun autour de son épaule", () => {
    for (const side of ["left", "right"]) {
      const arm = named(`arm-${side}`);
      expect(arm).toHaveLength(1);
      expect(arm[0]!.color).toBe("#e11d48");
      expect(named(`arm-${side}-hand`)).toHaveLength(1);
      // Le bras part de l'épaule : son milieu reste du même côté, tout près.
      expect(
        Math.abs(arm[0]!.offset[0] - AGENT_SHOULDERS[side as "left" | "right"][0]),
      ).toBeLessThan(0.05);
    }
  });

  it("classe les pièces : tête, bras gauche, bras droit, le reste est le corps fixe", () => {
    expect(isHeadPart("head")).toBe(true);
    expect(isHeadPart("hair")).toBe(true);
    expect(isHeadPart("glasses-lens")).toBe(true);
    expect(isHeadPart("cap-visor")).toBe(true);
    expect(isHeadPart("headset-band")).toBe(true);
    expect(isHeadPart("torso")).toBe(false);
    expect(armSideOf("arm-left")).toBe("left");
    expect(armSideOf("arm-right-hand")).toBe("right");
    expect(armSideOf("leg")).toBeNull();
  });

  it("est assis : tête au-dessus de l'assise, jambes vers l'avant (-Z), près du pivot", () => {
    expect(named("head")[0]!.offset[1]).toBeGreaterThan(0.5);
    for (const leg of named("leg").slice(0, 2)) expect(leg.offset[2]).toBeLessThan(0);
    expect(AGENT_NECK[1]).toBeGreaterThan(0.4);
    for (const p of parts) expect(Math.hypot(p.offset[0], p.offset[2])).toBeLessThan(0.9);
  });

  it("aucun accessoire par défaut", () => {
    for (const prefix of ["glasses", "cap", "headset"]) {
      expect(
        parts.some((p) => p.part.startsWith(prefix)),
        prefix,
      ).toBe(false);
    }
  });

  it("chaque accessoire ajoute ses pièces à la tête, sur le devant pour les lunettes", () => {
    const glasses = agentAvatarParts(character({ accessory: "glasses" }));
    const lenses = glasses.filter((p) => p.part === "glasses-lens");
    expect(lenses).toHaveLength(2);
    for (const lens of lenses) expect(lens.offset[2]).toBeLessThan(-0.1);
    const cap = agentAvatarParts(character({ accessory: "cap" }));
    expect(cap.find((p) => p.part === "cap-crown")!.color).toBe("#e11d48");
    expect(cap.some((p) => p.part === "cap-visor")).toBe(true);
    const headset = agentAvatarParts(character({ accessory: "headset" }));
    expect(headset.filter((p) => p.part === "headset-pad")).toHaveLength(2);
    expect(headset.some((p) => p.part === "headset-band")).toBe(true);
    for (const accessory of [glasses, cap, headset]) {
      for (const p of accessory.filter((q) => !parts.some((base) => base.part === q.part))) {
        expect(isHeadPart(p.part), p.part).toBe(true);
      }
    }
  });
});

describe("avatarPartsOf : toutes les pièces d'un avatar instancié, accessoires de pose compris (#8)", () => {
  const parts = avatarPartsOf(character());
  const ofJoint = (joint: string) => parts.filter((p) => p.joint === joint);

  it("chaque pièce est rattachée à une articulation : corps fixe, tête, bras gauche, bras droit", () => {
    expect(ofJoint("fixed").map((p) => p.part)).toEqual(expect.arrayContaining(["torso", "leg"]));
    expect(ofJoint("head").map((p) => p.part)).toEqual(expect.arrayContaining(["head", "hair"]));
    expect(ofJoint("armLeft").every((p) => p.part.startsWith("arm-left"))).toBe(true);
    expect(ofJoint("armRight").every((p) => p.part.startsWith("arm-right"))).toBe(true);
    expect(ofJoint("armLeft").length).toBeGreaterThanOrEqual(2);
  });

  it("la tête emporte cheveux et accessoire", () => {
    const withGlasses = avatarPartsOf(character({ accessory: "glasses" }));
    expect(
      withGlasses.filter((p) => p.part === "glasses-lens").every((p) => p.joint === "head"),
    ).toBe(true);
  });

  it("dossier, terminal et bulles de pensée sont des pièces de pose, masquables une à une", () => {
    for (const prop of ["folder", "terminal", "thoughts"] as const) {
      expect(parts.filter((p) => p.prop === prop).length, prop).toBeGreaterThan(0);
    }
    expect(parts.filter((p) => p.prop === "thoughts")).toHaveLength(3);
    expect(parts.filter((p) => p.prop === "terminal").length).toBeGreaterThanOrEqual(3);
    for (const p of parts.filter((q) => q.prop && q.prop !== "cup")) expect(p.joint).toBe("fixed");
  });

  it("la tasse de café est dans la main droite (#246)", () => {
    const cup = parts.filter((p) => p.prop === "cup");
    const hand = parts.find((p) => p.part === "arm-right-hand")!;
    expect(cup.length).toBeGreaterThan(0);
    for (const p of cup) {
      expect(p.joint).toBe("armRight");
      expect(p.offset[0]).toBeCloseTo(hand.offset[0], 5);
    }
  });

  it("jambes pliées et chaussures disparaissent ensemble quand l'agent est debout (#345)", () => {
    const seated = parts.filter((p) => p.part === "leg" || p.part === "shoe");
    expect(new Set(seated.map((p) => p.part))).toEqual(new Set(["leg", "shoe"]));
    for (const p of seated) expect(p.stance).toBe("seated");
  });

  it("n'utilise que les quatre formes unité partagées (donc au plus 5 groupes instanciés)", () => {
    expect(new Set(parts.map((p) => p.shape ?? "box"))).toEqual(
      new Set(["box", "sphere", "hemisphere"]),
    );
  });

  it("l'écran et le code du terminal et les bulles de pensée sont émissifs, le dossier est éclairé", () => {
    expect(parts.filter((p) => p.prop === "thoughts").every((p) => p.emissive)).toBe(true);
    expect(parts.filter((p) => p.prop === "terminal").every((p) => p.emissive)).toBe(true);
    expect(parts.find((p) => p.prop === "folder")!.emissive).toBeFalsy();
  });

  it("le terminal est posé sur le bureau, à droite de l'écran, incliné", () => {
    const frame = parts.find((p) => p.prop === "terminal")!;
    expect(frame.offset[0]).toBeGreaterThan(0.4);
    expect(frame.offset[2]).toBeLessThan(-0.6);
    expect(frame.rotation?.x).toBeLessThan(0);
  });
});

describe("agent détaillé de la maquette (#391)", () => {
  const parts = agentAvatarParts(character());
  const names = new Set(parts.map((p) => p.part));

  it("a un visage sur le devant de la tête, qui suit la tête", () => {
    for (const name of ["eye", "pupil", "brow", "mouth", "nose", "ear"]) {
      expect(names, name).toContain(name);
      expect(isHeadPart(name), name).toBe(true);
    }
    for (const eye of parts.filter((p) => p.part === "eye")) {
      expect(eye.offset[2]).toBeLessThan(-0.12);
    }
  });

  it("a des bras coudés : bras, coude, avant-bras et main, attachés à la même épaule", () => {
    for (const side of ["left", "right"]) {
      for (const suffix of ["", "-elbow", "-forearm", "-hand"]) {
        const name = `arm-${side}${suffix}`;
        expect(names, name).toContain(name);
        expect(armSideOf(name)).toBe(side);
      }
    }
  });

  it("chaque coiffure a sa silhouette, entièrement attachée à la tête", () => {
    const signatures = HAIR_STYLES.map((hairStyle) => {
      const hair = agentAvatarParts(character({ hairStyle })).filter((p) =>
        p.part.startsWith("hair"),
      );
      expect(hair.every((p) => isHeadPart(p.part))).toBe(true);
      return hair.map((p) => `${p.part}@${p.offset.join()}`).join();
    });
    expect(new Set(signatures).size).toBe(HAIR_STYLES.length);
  });

  it("le CEO a le même visage que les agents", () => {
    const ceo = new Set(ceoCharacterParts("#777777").map((p) => p.part));
    for (const name of ["eye", "pupil", "brow", "mouth", "nose", "ear"])
      expect(ceo).toContain(name);
  });
});
