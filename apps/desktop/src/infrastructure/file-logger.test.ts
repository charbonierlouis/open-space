import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileLogger } from "./file-logger";

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "os-desktop-logs-"));
  file = path.join(dir, "logs", "open-space.log");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const fixedNow = () => new Date("2026-03-04T05:06:07.000Z");

describe("FileLogger", () => {
  it("ajoute chaque ligne au fichier, horodatée, en créant le dossier", () => {
    const logger = new FileLogger({ file, now: fixedNow });
    logger.info("bonjour");
    logger.error("aïe");
    expect(readFileSync(file, "utf8")).toBe(
      "2026-03-04T05:06:07.000Z INFO bonjour\n2026-03-04T05:06:07.000Z ERROR aïe\n",
    );
  });

  it("ajoute la cause d'une erreur", () => {
    const logger = new FileLogger({ file, now: fixedNow });
    logger.error("échec", new Error("cause précise"));
    expect(readFileSync(file, "utf8")).toContain("échec cause précise");
  });

  it("neutralise les retours à la ligne et les séquences de contrôle d'une ligne", () => {
    const logger = new FileLogger({ file, now: fixedNow });
    logger.info("a\nb\u001b[31mc");
    const content = readFileSync(file, "utf8");
    expect(content.split("\n")).toHaveLength(2);
    expect(content).not.toContain("\u001b");
  });

  it("archive le fichier au démarrage quand il dépasse la taille maximale", () => {
    const logger = new FileLogger({ file, now: fixedNow, maxBytes: 10 });
    logger.info("première ligne assez longue");
    new FileLogger({ file, now: fixedNow, maxBytes: 10 }).info("seconde");
    expect(readFileSync(`${file}.old`, "utf8")).toContain("première ligne");
    expect(readFileSync(file, "utf8")).not.toContain("première ligne");
  });

  it("ne lève jamais : un journal illisible ne doit pas arrêter la coque", () => {
    writeFileSync(path.join(dir, "logs"), "un fichier à la place du dossier");
    const logger = new FileLogger({ file, now: fixedNow });
    expect(() => logger.info("x")).not.toThrow();
    expect(existsSync(file)).toBe(false);
  });

  it("crée le journal lisible par son seul propriétaire (0600)", () => {
    new FileLogger({ file, now: fixedNow }).info("x");
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});
