import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensurePrivateDirectory, writePrivateFile } from "./private-files";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), "os-priv-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const mode = (p: string) => statSync(p).mode & 0o777;

describe("private-files", () => {
  it("crée le dossier en 0700 (et le resserre s'il existe trop ouvert)", () => {
    const dir = path.join(root, ".open-space");
    ensurePrivateDirectory(dir);
    expect(mode(dir)).toBe(0o700);
    mkdirSync(path.join(root, "ouvert"), { mode: 0o755 });
    ensurePrivateDirectory(path.join(root, "ouvert"));
    expect(mode(path.join(root, "ouvert"))).toBe(0o700);
  });

  it("écrit un fichier en 0600, remplace atomiquement et resserre un ancien fichier ouvert", () => {
    const dir = path.join(root, "d");
    const file = path.join(dir, "secret.json");
    writePrivateFile(file, "un");
    expect(mode(file)).toBe(0o600);
    expect(mode(dir)).toBe(0o700);
    writeFileSync(file, "x", { mode: 0o644 });
    writePrivateFile(file, "deux");
    expect(readFileSync(file, "utf8")).toBe("deux");
    expect(mode(file)).toBe(0o600);
  });
});
