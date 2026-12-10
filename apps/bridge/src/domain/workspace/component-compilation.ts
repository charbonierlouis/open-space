import {
  MAX_COMPILE_ERROR_LENGTH,
  MAX_IMPORT_SPECIFIER_LENGTH,
  REACT_COMPONENT_EXTENSIONS,
  REACT_COMPONENT_MODULES,
} from "@open-space/shared/domain";

// Règles de la compilation d'un composant React (#153), contexte « Espace de travail » : quels
// fichiers se compilent, quelles importations sont admises, et comment un échec est présenté à l'app
// (court, sans chemin, sans caractère de contrôle). Aucune dépendance technique.

/** Langage d'entrée du compilateur, déduit de l'extension. */
export type ComponentLanguage = (typeof REACT_COMPONENT_EXTENSIONS)[number];

/** Langage du composant désigné par ce chemin ; `null` hors `.jsx` / `.tsx` (extension insensible à la casse). */
export function reactComponentLanguage(path: string): ComponentLanguage | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return null;
  const extension = name.slice(dot + 1).toLowerCase();
  return (REACT_COMPONENT_EXTENSIONS as readonly string[]).includes(extension)
    ? (extension as ComponentLanguage)
    : null;
}

/** Vrai si le spécificateur (exact) fait partie de la liste fermée des importations admises. */
export function isComponentModule(specifier: string): boolean {
  return (REACT_COMPONENT_MODULES as readonly string[]).includes(specifier);
}

// Caractères de contrôle (C0, DEL, C1) et séparateurs de ligne Unicode.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** Coupe à `max` unités UTF-16 sans séparer une paire de substitution. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/** Spécificateur refusé, tel qu'écrit : caractères de contrôle neutralisés, longueur bornée. */
export function sanitizeImportSpecifier(specifier: string): string {
  return cut(specifier.replace(CONTROL_CHARACTERS, "�"), MAX_IMPORT_SPECIFIER_LENGTH);
}

/** Message « ligne L, colonne C : texte » (colonne comptée à partir de 1, ligne à partir de 1). */
export function formatCompileMessage(error: {
  line?: number;
  column?: number;
  text: string;
}): string {
  if (error.line === undefined) return error.text;
  return `ligne ${error.line}, colonne ${(error.column ?? 0) + 1} : ${error.text}`;
}

// Chemins absolus POSIX (au moins deux segments) ou Windows (lecteur ou UNC).
const ABSOLUTE_PATHS =
  /(?:[A-Za-z]:[\\/]|\\\\)[^\s"'`:]*|(?<![^\s"'`(\[])(?:\/[^\s/"'`:]+){2,}\/?/g;

/** Message d'erreur présentable : sans caractère de contrôle ni chemin absolu, borné. */
export function sanitizeCompileMessage(message: string): string {
  const flat = message.replace(CONTROL_CHARACTERS, " ").replace(ABSOLUTE_PATHS, "…");
  return cut(flat, MAX_COMPILE_ERROR_LENGTH);
}

/** Vrai si le bundle contient `</script` ou `<!--` (quelle que soit la casse) : il casserait l'injection dans un `<script>`. */
export function containsForbiddenScriptSequence(bundle: string): boolean {
  return /<\/script|<!--/i.test(bundle);
}
