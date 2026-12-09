import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseStageArgs, stageClaudeBinaries } from "./stage-claude-binaries";

describe("stageClaudeBinaries : binaire Claude prêt pour l'empaquetage (#81)", () => {
  const staging = path.join("/repo", "apps", "desktop", "release", "staging", "claude");

  it("copie le binaire de chaque architecture demandée dans <plateforme>-<arch>, exécutable", () => {
    const copies: Array<{ from: string; to: string }> = [];
    const staged = stageClaudeBinaries({
      platform: "darwin",
      arches: ["arm64", "x64"],
      stagingDir: staging,
      resolve: (id) => `/store/${id}`,
      copy: (from, to) => copies.push({ from, to }),
    });
    expect(copies).toEqual([
      {
        from: "/store/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude",
        to: path.join(staging, "darwin-arm64", "claude"),
      },
      {
        from: "/store/@anthropic-ai/claude-agent-sdk-darwin-x64/claude",
        to: path.join(staging, "darwin-x64", "claude"),
      },
    ]);
    expect(staged).toEqual(copies.map((c) => c.to));
  });

  it("Windows : claude.exe", () => {
    const copies: string[] = [];
    stageClaudeBinaries({
      platform: "win32",
      arches: ["x64"],
      stagingDir: staging,
      resolve: (id) => `/store/${id}`,
      copy: (_from, to) => copies.push(to),
    });
    expect(copies).toEqual([path.join(staging, "win32-x64", "claude.exe")]);
  });

  it("échoue (sans rien copier) si le paquet d'une architecture n'est pas installé", () => {
    const copies: string[] = [];
    expect(() =>
      stageClaudeBinaries({
        platform: "darwin",
        arches: ["arm64", "x64"],
        stagingDir: staging,
        resolve: (id) => {
          if (id.includes("x64")) throw new Error("introuvable");
          return `/store/${id}`;
        },
        copy: (_from, to) => copies.push(to),
      }),
    ).toThrow(/darwin-x64/);
    expect(copies).toEqual([]);
  });
});

describe("parseStageArgs", () => {
  it("par défaut, la plateforme et l'architecture courantes", () => {
    expect(parseStageArgs([], "linux", "x64")).toEqual({ platform: "linux", arches: ["x64"] });
  });

  it("--arch répétable et --platform", () => {
    expect(
      parseStageArgs(["--platform", "darwin", "--arch", "arm64", "--arch", "x64"], "linux", "x64"),
    ).toEqual({
      platform: "darwin",
      arches: ["arm64", "x64"],
    });
  });

  it("refuse une option inconnue ou sans valeur", () => {
    expect(() => parseStageArgs(["--arch"], "linux", "x64")).toThrow(/--arch/);
    expect(() => parseStageArgs(["--publish"], "linux", "x64")).toThrow(/--publish/);
  });
});
