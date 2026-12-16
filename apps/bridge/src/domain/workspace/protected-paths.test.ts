import { describe, expect, it } from "vitest";
import { AUTO_EXECUTED_PATHS, isAutoExecutedSegment, isGitSegment } from "./protected-paths";

describe("fichiers auto-exécutés", () => {
  it("liste les dossiers et fichiers qui s'exécutent tout seuls", () => {
    expect(AUTO_EXECUTED_PATHS).toEqual([
      ".envrc",
      ".vscode",
      ".idea",
      ".husky",
      ".devcontainer",
      ".claude",
    ]);
  });

  it("reconnaît un segment auto-exécuté", () => {
    expect(isAutoExecutedSegment(".vscode")).toBe(true);
    expect(isAutoExecutedSegment("src")).toBe(false);
  });

  it("reconnaît le dossier .git", () => {
    expect(isGitSegment(".git")).toBe(true);
    expect(isGitSegment(".github")).toBe(false);
  });
});
