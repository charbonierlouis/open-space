import { describe, expect, it } from "vitest";
import {
  ACCESSORIES,
  SKIN_TONES,
  accessoryFor,
  skinToneFor,
  HAIR_STYLES,
  hairStyleFor,
} from "./agent-look";
import { hairColorFor, placeCharacters } from "./characters";

const ids = Array.from({ length: 300 }, (_, i) => `agent-${i}-${(i * 7919).toString(16)}`);

describe("apparence d'un agent : accessoire et teint dérivés de l'identité (#8)", () => {
  it("sont stables : le même identifiant donne toujours la même apparence", () => {
    for (const id of ids.slice(0, 20)) {
      expect(accessoryFor(id)).toBe(accessoryFor(id));
      expect(skinToneFor(id)).toBe(skinToneFor(id));
    }
  });

  it("restent dans les listes connues et les utilisent toutes (variété dans l'équipe)", () => {
    const accessories = new Set(ids.map(accessoryFor));
    const skins = new Set(ids.map(skinToneFor));
    expect(accessories).toEqual(new Set(ACCESSORIES));
    expect(skins).toEqual(new Set(SKIN_TONES));
  });

  it("ne dépendent pas les uns des autres : un même accessoire se voit avec plusieurs teints et cheveux", () => {
    const withGlasses = ids.filter((id) => accessoryFor(id) === "glasses");
    expect(new Set(withGlasses.map(skinToneFor)).size).toBeGreaterThan(1);
    expect(new Set(withGlasses.map(hairColorFor)).size).toBeGreaterThan(1);
  });

  it("deux agents d'une même équipe se distinguent presque toujours (tenue, cheveux, teint, accessoire)", () => {
    const look = (id: string) => [hairColorFor(id), skinToneFor(id), accessoryFor(id)].join("|");
    expect(new Set(ids.map(look)).size).toBeGreaterThan(20);
  });

  it("le personnage placé porte teint et accessoire de son identité, et la tenue de l'agent", () => {
    const [character] = placeCharacters([
      {
        id: "w",
        position: { x: 0, z: 0 },
        rotationY: 0,
        occupant: { id: "agent-x", color: "#0ea5e9" },
      },
    ]);
    expect(character).toMatchObject({
      color: "#0ea5e9",
      skinColor: skinToneFor("agent-x"),
      accessory: accessoryFor("agent-x"),
    });
  });
});

describe("coiffure (#391)", () => {
  it("dérivée de l'identité, stable, et variée d'un agent à l'autre", () => {
    expect(hairStyleFor("agent-1")).toBe(hairStyleFor("agent-1"));
    const styles = new Set(Array.from({ length: 40 }, (_, i) => hairStyleFor(`agent-${i}`)));
    expect(styles.size).toBe(HAIR_STYLES.length);
  });
});
