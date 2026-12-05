import { MAX_DELIVERABLE_PATH_LENGTH } from "@open-space/shared/domain";

/** Chemin de fichier relatif au projet, validé : segments et forme canonique (`/`, NFC). */
export type ProjectFilePathResult =
  | { ok: true; path: string; segments: string[] }
  /** Aucun détail : le motif du refus ne doit rien apprendre à un appelant non fiable. */
  | { ok: false };

const DRIVE_LETTER = /^[A-Za-z]:/;

/**
 * Valide un chemin de fichier relatif au projet (entrée NON fiable) : chaîne non vide d'au plus
 * `MAX_DELIVERABLE_PATH_LENGTH` caractères, ni absolu (`/`, lecteur Windows, UNC), ni `\0`, ni `\`,
 * segments non vides, ni `.` ni `..`. Les encodages (`%2e%2e`) ne sont jamais interprétés. Le
 * résultat est normalisé en NFC.
 */
export function parseProjectFilePath(raw: unknown): ProjectFilePathResult {
  if (typeof raw !== "string" || raw === "") return { ok: false };
  const path = raw.normalize("NFC");
  if (path.length > MAX_DELIVERABLE_PATH_LENGTH) return { ok: false };
  if (path.startsWith("/") || DRIVE_LETTER.test(path)) return { ok: false };
  if (path.includes("\0") || path.includes("\\")) return { ok: false };
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return { ok: false };
  }
  return { ok: true, path, segments };
}

/** Nom du fichier : dernier segment d'un chemin relatif en `/`. */
export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
