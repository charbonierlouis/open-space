import { describe, expect, it } from "vitest";
import {
  MAX_LISTED_PROJECTS,
  MAX_PROJECT_NAME_LENGTH,
  MAX_SCANNED_ENTRIES,
  selectProjects,
  type DirectoryEntry,
} from "./project-listing";

const ROOT = "/ws";
const dir = (name: string): DirectoryEntry => ({ kind: "directory", name });
const file = (name: string): DirectoryEntry => ({ kind: "other", name });
const link = (name: string, realPath: string | null, targetIsDirectory = true): DirectoryEntry => ({
  kind: "link",
  name,
  realPath,
  targetIsDirectory,
});
const names = (entries: DirectoryEntry[], complete = true) =>
  selectProjects(ROOT, entries, complete, "/").names;

describe("selectProjects : constantes", () => {
  it("valent 5000 entrées lues, 200 projets, 255 caractères", () => {
    expect(MAX_SCANNED_ENTRIES).toBe(5000);
    expect(MAX_LISTED_PROJECTS).toBe(200);
    expect(MAX_PROJECT_NAME_LENGTH).toBe(255);
  });
});

describe("selectProjects : entrées retenues", () => {
  it("garde les dossiers et écarte les fichiers et autres entrées", () => {
    expect(names([dir("a"), file("b.txt"), dir("c")])).toEqual(["a", "c"]);
  });

  it("garde un lien dont la cible est un dossier strictement dans la racine", () => {
    expect(names([link("raccourci", "/ws/vrai/projet")])).toEqual(["raccourci"]);
    expect(names([link("raccourci", "/ws/vrai")])).toEqual(["raccourci"]);
  });

  it("écarte un lien qui sort de la racine (y compris vers un dossier voisin au préfixe commun)", () => {
    expect(names([link("dehors", "/etc")])).toEqual([]);
    expect(names([link("voisin", "/ws-evil/x")])).toEqual([]);
    expect(names([link("voisin", "/wsx")])).toEqual([]);
  });

  it("écarte un lien vers la racine elle-même", () => {
    expect(names([link("racine", "/ws")])).toEqual([]);
    expect(names([link("racine", "/ws/")])).toEqual([]);
  });

  it("écarte un lien pendant (cible illisible)", () => {
    expect(names([link("pendant", null, false)])).toEqual([]);
  });

  it("écarte un lien vers un fichier de la racine", () => {
    expect(names([link("vers-fichier", "/ws/f.txt", false)])).toEqual([]);
  });

  it("respecte le séparateur fourni (chemins Windows)", () => {
    const result = selectProjects(
      "C:\\ws",
      [link("ok", "C:\\ws\\a"), link("hors", "C:\\wsx\\a"), link("racine", "C:\\ws")],
      true,
      "\\",
    );
    expect(result.names).toEqual(["ok"]);
  });
});

describe("selectProjects : noms exclus (jamais neutralisés)", () => {
  it.each([
    [".git", "commence par un point"],
    [".cache", "commence par un point"],
    ["a\u0000b", "octet nul"],
    ["a\nb", "saut de ligne"],
    ["a\tb", "tabulation"],
    ["a\u001fb", "U+001F"],
    ["a\u007fb", "U+007F"],
    ["a\u0085b", "U+0085"],
    ["a\u009fb", "U+009F"],
    ["a\u200eb", "marque gauche-droite"],
    ["a\u200fb", "marque droite-gauche"],
    ["a\u202ab", "U+202A"],
    ["a\u202eb", "U+202E (inversion de texte)"],
    ["a\u2066b", "U+2066"],
    ["a\u2069b", "U+2069"],
    ["a\\b", "antislash"],
    [" a", "espace en tête"],
    ["a ", "espace en fin"],
    ["x".repeat(MAX_PROJECT_NAME_LENGTH + 1), "trop long"],
  ])("exclut %j (%s)", (name) => {
    expect(names([dir(name), dir("ok")])).toEqual(["ok"]);
  });

  it.each([
    ["a b", "espace au milieu"],
    ["é-projet", "accent"],
    ["a.b", "point au milieu"],
    ["日本語", "idéogrammes"],
    ["a\u00a0b", "espace insécable au milieu (U+00A0, hors contrôle)"],
    ["a\u00a0", "espace insécable en fin (non classée comme espace ASCII)"],
    ["x".repeat(MAX_PROJECT_NAME_LENGTH), "exactement la longueur maximale"],
  ])("garde %j (%s)", (name) => {
    expect(names([dir(name)])).toEqual([name]);
  });

  it("applique les mêmes filtres de nom aux liens", () => {
    expect(names([link(".lien", "/ws/a"), link("ok", "/ws/a")])).toEqual(["ok"]);
  });
});

describe("selectProjects : tri", () => {
  it("insensible à la casse, puis par valeur brute", () => {
    expect(names([dir("b"), dir("B"), dir("a"), dir("A"), dir("c")])).toEqual([
      "A",
      "a",
      "B",
      "b",
      "c",
    ]);
  });

  it("ne dépend pas de l'ordre de lecture", () => {
    expect(names([dir("zèbre"), dir("Zoo"), dir("alpha")])).toEqual(["alpha", "Zoo", "zèbre"]);
    expect(names([dir("alpha"), dir("zèbre"), dir("Zoo")])).toEqual(["alpha", "Zoo", "zèbre"]);
  });
});

describe("selectProjects : bornes et troncature", () => {
  it("sans dépassement : truncated est faux", () => {
    expect(selectProjects(ROOT, [dir("a")], true, "/")).toEqual({ names: ["a"], truncated: false });
  });

  it("une lecture incomplète donne truncated", () => {
    expect(selectProjects(ROOT, [dir("a")], false, "/")).toEqual({ names: ["a"], truncated: true });
  });

  it("garde au plus 200 noms (les premiers du tri) et signale la troncature", () => {
    const entries = Array.from({ length: MAX_LISTED_PROJECTS + 1 }, (_, i) =>
      dir(`p${String(i).padStart(3, "0")}`),
    );
    const result = selectProjects(ROOT, entries.reverse(), true, "/");
    expect(result.names).toHaveLength(MAX_LISTED_PROJECTS);
    expect(result.names[0]).toBe("p000");
    expect(result.names.at(-1)).toBe("p199");
    expect(result.truncated).toBe(true);
  });

  it("exactement 200 noms : pas de troncature", () => {
    const entries = Array.from({ length: MAX_LISTED_PROJECTS }, (_, i) => dir(`p${i}`));
    expect(selectProjects(ROOT, entries, true, "/")).toMatchObject({ truncated: false });
  });

  it("au-delà de 5000 entrées lues : les suivantes sont ignorées et truncated", () => {
    const entries: DirectoryEntry[] = Array.from({ length: MAX_SCANNED_ENTRIES }, (_, i) =>
      file(`f${i}`),
    );
    entries.push(dir("tardif"));
    const result = selectProjects(ROOT, entries, true, "/");
    expect(result.names).toEqual([]);
    expect(result.truncated).toBe(true);
  });

  it("exactement 5000 entrées lues et lecture complète : pas de troncature", () => {
    const entries: DirectoryEntry[] = Array.from({ length: MAX_SCANNED_ENTRIES }, (_, i) =>
      file(`f${i}`),
    );
    expect(selectProjects(ROOT, entries, true, "/").truncated).toBe(false);
  });
});
