import { describe, expect, it } from "vitest";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { resolveProjectFile } from "./resolve-project-file";

describe("resolveProjectFile — dossier de travail sensible", () => {
  it.each([
    ["/ws/repo/.git", "config"],
    ["/ws/x/.aws", "credentials"],
    ["/ws/.ssh/projet", "notes.md"],
  ])("refuse un fichier ordinaire dans le projet %s", (project, file) => {
    const fs = new InMemoryWorkspaceFileSystem().addFile(`${project}/${file}`, "secret");
    expect(resolveProjectFile(fs, project, [file])).toEqual({ ok: false, reason: "sensitive" });
  });

  it("accepte un projet ordinaire", () => {
    const fs = new InMemoryWorkspaceFileSystem().addFile("/ws/projet/a.md", "x");
    expect(resolveProjectFile(fs, "/ws/projet", ["a.md"])).toMatchObject({ ok: true });
  });
});
