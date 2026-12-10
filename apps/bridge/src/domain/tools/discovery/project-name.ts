import { neutralizeControlCharacters } from "../../text/neutralize";
import { MAX_PROJECT_NAME_LENGTH } from "../../workspace/project-listing";

/** Nom de repli d'un projet dont le chemin n'a aucun segment (racine, chemin vide). */
const FALLBACK_NAME = "projet";

/**
 * Nom d'un projet d'après son chemin : dernier segment, neutralisé et coupé à
 * `MAX_PROJECT_NAME_LENGTH`. Seul ce nom quitte le bridge, jamais le chemin.
 */
export function projectNameOf(projectPath: string): string {
  const last = projectPath
    .split(/[\\/]/)
    .filter((segment) => segment !== "")
    .pop();
  if (last === undefined) return FALLBACK_NAME;
  return neutralizeControlCharacters(last).slice(0, MAX_PROJECT_NAME_LENGTH);
}
