import path from "node:path";
import { describe, expect, it } from "vitest";
import { existingAncestor, outOfAsar } from "./embedded-libraries";

describe("outOfAsar", () => {
  it("redirige l'archive asar vers son dossier dépaqueté", () => {
    expect(outOfAsar("/opt/app/resources/app.asar/dist")).toBe(
      "/opt/app/resources/app.asar.unpacked/dist",
    );
    expect(outOfAsar("C:\\r\\app.asar\\dist")).toBe("C:\\r\\app.asar.unpacked\\dist");
    expect(outOfAsar("/opt/app/resources/app.asar")).toBe("/opt/app/resources/app.asar.unpacked");
  });

  it("laisse un autre chemin intact (y compris un nom qui commence par app.asar)", () => {
    expect(outOfAsar("/home/u/bridge/dist")).toBe("/home/u/bridge/dist");
    expect(outOfAsar("/x/app.asarX/dist")).toBe("/x/app.asarX/dist");
  });
});

describe("existingAncestor", () => {
  const exists = (known: string[]) => (dir: string) => known.includes(dir);

  it("le dossier lui-même s'il existe", () => {
    expect(existingAncestor("/a/b", exists(["/a/b", "/a"]))).toBe("/a/b");
  });

  it("sinon le plus proche ancêtre qui existe (app.asar.unpacked/dist n'existe pas)", () => {
    const dir = path.join("/r", "app.asar.unpacked", "dist");
    expect(existingAncestor(dir, exists([path.join("/r", "app.asar.unpacked"), "/r"]))).toBe(
      path.join("/r", "app.asar.unpacked"),
    );
  });

  it("aucun ancêtre : la racine", () => {
    expect(existingAncestor("/a/b", exists([]))).toBe("/");
  });
});
