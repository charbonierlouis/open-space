import { describe, expect, it } from "vitest";
import { FakeLogger } from "../testing/fake-logger";
import { InMemoryWorkspaceFileSystem } from "../testing/in-memory-workspace-file-system";
import { ListProjects } from "./list-projects";

describe("ListProjects.listDirectories — projets connus du bridge (#148)", () => {
  it("renvoie les mêmes projets que execute, avec leur dossier réel, pour lire leur `.mcp.json`", () => {
    const fs = new InMemoryWorkspaceFileSystem()
      .addDir("/ws/beta")
      .addDir("/ws/alpha")
      .addDir("/ws/.cache")
      .addFile("/ws/notes.txt");
    const listProjects = new ListProjects(fs, "/ws", new FakeLogger());
    expect(listProjects.listDirectories()).toEqual({
      projects: [
        { name: "alpha", directory: "/ws/alpha" },
        { name: "beta", directory: "/ws/beta" },
      ],
      truncated: false,
    });
    expect(listProjects.execute().names).toEqual(["alpha", "beta"]);
  });

  it("racine absente : aucun projet", () => {
    const listProjects = new ListProjects(
      new InMemoryWorkspaceFileSystem(),
      "/absente",
      new FakeLogger(),
    );
    expect(listProjects.listDirectories()).toEqual({ projects: [], truncated: false });
  });
});
