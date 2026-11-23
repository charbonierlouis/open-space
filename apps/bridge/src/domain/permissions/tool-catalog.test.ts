import { describe, expect, it } from "vitest";
import {
  fileToolTargets,
  globHasParentReference,
  globStaticPrefix,
  isInteractiveTool,
  isWriteTool,
  writtenPaths,
} from "./tool-catalog";

describe("catalogue des outils", () => {
  it("distingue outils interactifs et d'écriture", () => {
    expect(isInteractiveTool("AskUserQuestion")).toBe(true);
    expect(isInteractiveTool("Read")).toBe(false);
    expect(isWriteTool("Edit")).toBe(true);
    expect(isWriteTool("Read")).toBe(false);
  });
});

describe("fileToolTargets", () => {
  it("ignore les outils qui ne sont pas des outils fichiers", () => {
    expect(fileToolTargets("Bash", { command: "ls" })).toBeNull();
  });

  it("extrait le chemin d'un outil fichier", () => {
    expect(fileToolTargets("Read", { file_path: "a.txt" })).toEqual({
      entries: [{ kind: "path", value: "a.txt" }],
      missingRequired: false,
    });
  });

  it("marque un chemin non textuel ou démarrant par ~ comme invalide", () => {
    expect(fileToolTargets("Read", { file_path: 3 })?.entries).toEqual([{ kind: "invalid" }]);
    expect(fileToolTargets("Read", { file_path: "~/.bashrc" })?.entries).toEqual([
      { kind: "invalid" },
    ]);
  });

  it("exige un chemin pour Read mais pas pour LS", () => {
    expect(fileToolTargets("Read", {})?.missingRequired).toBe(true);
    expect(fileToolTargets("Read", null)?.missingRequired).toBe(true);
    expect(fileToolTargets("Read", { file_path: "" })?.missingRequired).toBe(true);
    expect(fileToolTargets("LS", {})?.missingRequired).toBe(false);
  });
});

describe("writtenPaths", () => {
  it("renvoie les chemins non vides d'un outil d'écriture", () => {
    expect(writtenPaths("Write", { file_path: ".envrc" })).toEqual([".envrc"]);
    expect(writtenPaths("Write", { file_path: "" })).toEqual([]);
    expect(writtenPaths("Write", { file_path: 4 })).toEqual([]);
  });

  it("renvoie vide pour un outil de lecture ou une entrée invalide", () => {
    expect(writtenPaths("Read", { file_path: "a" })).toEqual([]);
    expect(writtenPaths("Write", "x")).toEqual([]);
    expect(writtenPaths("Write", null)).toEqual([]);
  });
});

describe("motifs Glob", () => {
  it("détecte une remontée de dossier ou un ~", () => {
    expect(globHasParentReference("../x")).toBe(true);
    expect(globHasParentReference("{../..,x}/*")).toBe(true);
    expect(globHasParentReference("~/x")).toBe(true);
    expect(globHasParentReference("src/**/*.ts")).toBe(false);
  });

  it("extrait la partie statique avant le premier joker", () => {
    expect(globStaticPrefix("/a/b/*.ts")).toBe("/a/b/");
    expect(globStaticPrefix("/a/b{c,d}")).toBe("/a/b");
    expect(globStaticPrefix("/a/b")).toBe("/a/b");
  });
});
