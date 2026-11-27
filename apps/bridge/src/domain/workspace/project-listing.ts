import { isInside, pathSegments } from "./path-segments";

/** Entrées directes lues au plus dans la racine ; au-delà, la liste est tronquée. */
export const MAX_SCANNED_ENTRIES = 5000;
/** Projets listés au plus (même valeur que `MAX_LISTED_PROJECTS` du protocole, vérifiée à l'interface). */
export const MAX_LISTED_PROJECTS = 200;
/** Longueur maximale d'un nom de projet (même valeur que `MAX_PROJECT_NAME_LENGTH` du protocole). */
export const MAX_PROJECT_NAME_LENGTH = 255;

/** Entrée directe d'un dossier, telle que lue sur le disque (par `name`, sans chemin). */
export type DirectoryEntry =
  | { kind: "directory"; name: string }
  | {
      kind: "link";
      name: string;
      /** Chemin réel de la cible ; `null` si le lien est pendant ou non résoluble. */
      realPath: string | null;
      targetIsDirectory: boolean;
    }
  | { kind: "other"; name: string };

/** Entrée directe telle que listée, avant résolution des liens (aucun accès à leur cible). */
export interface ListedEntry {
  kind: "directory" | "link" | "other";
  name: string;
}

/** Cible d'un lien : chemin réel (`null` si pendant) et nature. */
export interface LinkTarget {
  realPath: string | null;
  targetIsDirectory: boolean;
}

export interface ProjectSelection {
  names: string[];
  /** Vrai si des projets ont été laissés de côté (lecture incomplète, trop d'entrées ou de noms). */
  truncated: boolean;
}

/** Caractère de contrôle (C0, DEL, C1) ou de direction (marques et isolats bidirectionnels). */
function isForbiddenCharacter(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/**
 * Nom utilisable tel quel comme `workingDirectory` : exclu (jamais neutralisé, sinon il ne désignerait
 * plus le dossier) s'il est caché, ambigu à l'affichage ou trop long.
 */
export function isListableName(name: string): boolean {
  return (
    name.length > 0 &&
    name.length <= MAX_PROJECT_NAME_LENGTH &&
    !name.startsWith(".") &&
    !name.includes("\\") &&
    // `trim` retire toutes les espaces Unicode (y compris l'insécable) : exclusion volontairement stricte.
    name === name.trim() &&
    ![...name].some((character) => isForbiddenCharacter(character.codePointAt(0)!))
  );
}

/** Dossier réel, strictement à l'intérieur de la racine (comparaison par segments). */
function isProjectTarget(root: string, realPath: string, separator: string): boolean {
  return (
    isInside(root, realPath, separator) &&
    pathSegments(realPath, separator).length > pathSegments(root, separator).length
  );
}

function isProject(root: string, entry: DirectoryEntry, separator: string): boolean {
  switch (entry.kind) {
    case "directory":
      return true;
    case "link":
      return (
        entry.targetIsDirectory &&
        entry.realPath !== null &&
        isProjectTarget(root, entry.realPath, separator)
      );
    case "other":
      return false;
  }
}

/**
 * Sélectionne les projets d'une racine : sous-dossiers directs (dossiers, ou liens vers un dossier
 * strictement dans la racine), noms listables, triés sans tenir compte de la casse puis par valeur
 * brute, au plus `MAX_LISTED_PROJECTS`. `root` est la racine **réelle** ; `complete` indique que la
 * lecture du dossier est allée à son terme. Pur : rien d'autre que des noms n'en sort.
 */
export function selectProjects(
  root: string,
  entries: readonly DirectoryEntry[],
  complete: boolean,
  separator: string,
): ProjectSelection {
  const scanned = entries.slice(0, MAX_SCANNED_ENTRIES);
  const names = scanned
    .filter((entry) => isListableName(entry.name) && isProject(root, entry, separator))
    .map((entry) => entry.name)
    .sort(compareNames);
  return {
    names: names.slice(0, MAX_LISTED_PROJECTS),
    truncated: !complete || entries.length > scanned.length || names.length > MAX_LISTED_PROJECTS,
  };
}

function compareNames(a: string, b: string): number {
  const lowerA = a.toLowerCase();
  const lowerB = b.toLowerCase();
  if (lowerA !== lowerB) return lowerA < lowerB ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
