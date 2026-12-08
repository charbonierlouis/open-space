import { MIN_PROTOCOL_VERSION, PROTOCOL_VERSION } from "@open-space/shared/domain";
import { describe, expect, it } from "vitest";
import { checkCompatibility, refusalSide } from "./protocol-compatibility";

const range = (min: number, max: number) => ({ min, max });

describe("checkCompatibility", () => {
  it("versions égales : compatibles, à cette version", () => {
    expect(checkCompatibility(range(12, 12), range(12, 12))).toEqual({
      compatible: true,
      version: 12,
    });
  });

  it("site N+1 rétrocompatible face à un bridge N : version commune la plus haute", () => {
    expect(checkCompatibility(range(12, 13), range(12, 12))).toEqual({
      compatible: true,
      version: 12,
    });
  });

  it("bridge N+1 face à un site N : compatible, à la version du site", () => {
    expect(checkCompatibility(range(12, 12), range(12, 13))).toEqual({
      compatible: true,
      version: 12,
    });
  });

  it("plages qui se recouvrent : la plus haute version commune", () => {
    expect(checkCompatibility(range(11, 14), range(12, 13))).toEqual({
      compatible: true,
      version: 13,
    });
  });

  it("bridge entièrement sous le site : le bridge est trop ancien", () => {
    expect(checkCompatibility(range(12, 13), range(10, 11))).toEqual({
      compatible: false,
      outdated: "bridge",
    });
  });

  it("site entièrement sous le bridge : le site est trop ancien", () => {
    expect(checkCompatibility(range(12, 13), range(14, 15))).toEqual({
      compatible: false,
      outdated: "app",
    });
  });
});

describe("refusalSide", () => {
  it("retient le côté annoncé par le bridge", () => {
    expect(refusalSide({ bridgeMax: 20, bridgeMin: 19, outdated: "bridge" })).toBe("bridge");
  });

  it("déduit le côté d'un bridge ≤ v12 sans plage : bridge plus ancien que le site", () => {
    expect(refusalSide({ bridgeMax: MIN_PROTOCOL_VERSION - 1 })).toBe("bridge");
  });

  it("déduit le côté d'un bridge futur sans plage : site trop ancien", () => {
    expect(refusalSide({ bridgeMax: PROTOCOL_VERSION + 1 })).toBe("app");
  });

  it("déduit le côté depuis la plage annoncée du bridge", () => {
    expect(refusalSide({ bridgeMax: PROTOCOL_VERSION + 2, bridgeMin: PROTOCOL_VERSION + 1 })).toBe(
      "app",
    );
  });
});
