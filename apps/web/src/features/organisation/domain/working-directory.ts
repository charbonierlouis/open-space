import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

const MAX_LENGTH = 255;

/** Caractères de contrôle : U+0000–U+001F et U+007F. */
const hasControlCharacter = (value: string): boolean =>
  [...value].some((char) => {
    const code = char.charCodeAt(0);
    return code <= 0x1f || code === 0x7f;
  });
const WINDOWS_DRIVE = /^[A-Za-z]:/;

const refuse = (message: string) => invalid("workingDirectory", message);

/**
 * Normalise le dossier de travail d'un bureau (contrat de confinement du bridge, côté app) :
 * chemin relatif, sans `..` ni `.git`, découpé sur `/` (segments rognés, puis vides et `.` retirés). La valeur
 * stockée est la forme normalisée (`./a//b/` → `a/b`).
 */
export function normalizeWorkingDirectory(raw: string): Result<string, OrganisationError> {
  if (hasControlCharacter(raw)) return refuse("Le projet contient un caractère de contrôle.");
  if (raw.includes("\\")) return refuse("Le projet ne doit pas contenir d'antislash.");
  if (raw.startsWith("/") || raw.startsWith("~") || WINDOWS_DRIVE.test(raw)) {
    return refuse("Le projet doit être un chemin relatif.");
  }
  // Segments rognés : un segment fait d'espaces est vide (« "   " » n'est pas un projet) et les
  // espaces autour d'un nom n'en font pas partie (« "  mon-projet" » donne « mon-projet »).
  const segments = raw
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment !== "" && segment !== ".");
  if (segments.some((segment) => segment === "..")) {
    return refuse("Le projet ne doit pas remonter l'arborescence (..).");
  }
  if (segments.some((segment) => segment.toLowerCase() === ".git")) {
    return refuse("Le projet ne doit pas contenir de dossier .git.");
  }
  if (segments.length === 0) return refuse("Le projet est requis.");
  const normalized = segments.join("/");
  if (normalized.length > MAX_LENGTH) {
    return refuse(`Le projet ne doit pas dépasser ${MAX_LENGTH} caractères.`);
  }
  return ok(normalized);
}

/**
 * Projet facultatif (#138) : vide ou fait d'espaces, le bureau est « sans projet » (valeur `""`, comme
 * le bureau du CEO) et le projet se choisit plus tard ; sinon mêmes règles que `normalizeWorkingDirectory`.
 */
export function normalizeOptionalWorkingDirectory(raw: string): Result<string, OrganisationError> {
  return raw.trim() === "" ? ok("") : normalizeWorkingDirectory(raw);
}
