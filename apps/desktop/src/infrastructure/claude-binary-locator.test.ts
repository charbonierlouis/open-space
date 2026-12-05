import { describe, expect, it } from "vitest";
import { claudeBinaryCandidates, locateClaudeBinary } from "./claude-binary-locator";

describe("claudeBinaryCandidates : paquets du binaire Claude livrés avec le SDK", () => {
  it.each([
    ["darwin", "arm64", ["@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"]],
    ["win32", "x64", ["@anthropic-ai/claude-agent-sdk-win32-x64/claude.exe"]],
    [
      "linux",
      "x64",
      [
        "@anthropic-ai/claude-agent-sdk-linux-x64/claude",
        "@anthropic-ai/claude-agent-sdk-linux-x64-musl/claude",
      ],
    ],
  ])("%s %s", (platform, arch, expected) => {
    expect(claudeBinaryCandidates(platform, arch)).toEqual(expected);
  });
});

describe("locateClaudeBinary", () => {
  it("renvoie le premier candidat que le résolveur trouve", () => {
    const resolve = (id: string) => {
      if (id.includes("musl")) return "/sdk/musl/claude";
      throw new Error("introuvable");
    };
    expect(locateClaudeBinary("linux", "x64", resolve)).toBe("/sdk/musl/claude");
  });

  it("renvoie null quand aucun paquet n'est installé", () => {
    expect(
      locateClaudeBinary("darwin", "arm64", () => {
        throw new Error("introuvable");
      }),
    ).toBeNull();
  });
});
