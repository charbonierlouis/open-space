import {
  DELIVERABLE_ORIGINS,
  DEFAULT_DELIVERABLE_MIME,
  DELIVERABLE_TYPES_BY_EXTENSION,
  MAX_DELIVERABLES_PER_TASK,
  MAX_DELIVERABLE_PATH_LENGTH,
  MAX_DELIVERABLE_TITLE_LENGTH,
  REACT_COMPONENT_EXTENSIONS,
  REACT_COMPONENT_PROTOCOL_VERSION,
  SENSITIVE_FILE_PATTERNS,
  SENSITIVE_PATH_SEGMENTS,
  type DeliverableKind,
  type DeliverableOrigin,
  type DeliverableReadMode,
  type Id,
} from "@open-space/shared/domain";
import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

/**
 * Livrable (#124) : objet-valeur décrivant un fichier produit par un agent pendant une tâche. Il ne
 * porte QUE des métadonnées : le contenu reste sur l'ordinateur de l'utilisateur et n'est jamais
 * transmis ni stocké par le serveur. `path` est relatif au dossier de travail du projet, séparateur
 * `/` ; `kind` est toujours recalculé depuis l'extension (jamais lu dans une entrée).
 */
export interface Deliverable {
  readonly path: string;
  readonly kind: DeliverableKind;
  readonly title: string;
  readonly bytes: number;
  readonly origin: DeliverableOrigin;
}

/**
 * Livrable enregistré : rattaché à la tâche, à l'agent (nul s'il a été congédié) et au bureau qui
 * l'ont produit. `workingDirectory` est celui du bureau au moment de la fin de tâche : il fige le
 * projet où lire le fichier même si le bureau change de projet ensuite.
 */
export interface TaskDeliverable extends Deliverable {
  readonly id: Id;
  readonly taskId: Id;
  readonly agentId: Id | null;
  readonly officeId: Id;
  readonly workingDirectory: string;
  readonly createdAt: number;
}

/** Champs acceptés d'une entrée : toute autre clé (a fortiori un champ de contenu) la rend invalide. */
const REPORT_FIELDS: ReadonlySet<string> = new Set(["path", "title", "bytes", "origin"]);

/** Dernier segment d'un chemin relatif. */
const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/**
 * Type d'un livrable d'après l'extension (insensible à la casse) ; `other` si elle est inconnue ou
 * absente. Le contenu n'est jamais lu, et la table est interrogée sans toucher au prototype
 * (`constructor`, `toString`… ne sont pas des extensions).
 */
export function deliverableKindOf(path: string): DeliverableKind {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "other";
  const extension = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(DELIVERABLE_TYPES_BY_EXTENSION, extension)
    ? (DELIVERABLE_TYPES_BY_EXTENSION[extension]?.kind ?? "other")
    : "other";
}

/**
 * Type MIME à donner au contenu d'un livrable, d'après l'extension seule (table partagée) : le
 * contenu, produit par un agent, n'est jamais « reniflé ». Inconnu : `application/octet-stream`.
 */
export function deliverableMimeOf(path: string): string {
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return DEFAULT_DELIVERABLE_MIME;
  const extension = name.slice(dot + 1).toLowerCase();
  return Object.hasOwn(DELIVERABLE_TYPES_BY_EXTENSION, extension)
    ? (DELIVERABLE_TYPES_BY_EXTENSION[extension]?.mime ?? DEFAULT_DELIVERABLE_MIME)
    : DEFAULT_DELIVERABLE_MIME;
}

/**
 * Mode de lecture à demander au bridge (#153) : `compiled` seulement pour un `.jsx` / `.tsx` ET si la
 * version négociée du protocole est au moins `REACT_COMPONENT_PROTOCOL_VERSION`. Un bridge plus ancien
 * ignorerait `mode` et renverrait la source : le web ne le demande donc jamais.
 */
export function readModeFor(
  path: string,
  protocolVersion: number | null | undefined,
): DeliverableReadMode {
  if (protocolVersion == null || protocolVersion < REACT_COMPONENT_PROTOCOL_VERSION) return "raw";
  const name = fileName(path);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "raw";
  const extension = name.slice(dot + 1).toLowerCase();
  return (REACT_COMPONENT_EXTENSIONS as readonly string[]).includes(extension) ? "compiled" : "raw";
}

/**
 * Un script peut être placé tel quel dans une balise `<script>` : il ne contient ni `</script`
 * (quelle que soit la casse), qui fermerait la balise, ni `<!--`, qui change l'état de l'analyseur
 * HTML. Le bridge le garantit ; le web le revérifie, le bundle venant d'un fichier non fiable.
 */
export function isInjectableScript(script: string): boolean {
  return !/<\/script/i.test(script) && !script.includes("<!--");
}

/** Fichier ou dossier sensible (secrets, clés, dépôt git…) : jamais livrable. */
export function isSensitiveDeliverablePath(path: string): boolean {
  const segments = path.split("/");
  if (segments.some((segment) => SENSITIVE_PATH_SEGMENTS.includes(segment.toLowerCase()))) {
    return true;
  }
  const name = segments[segments.length - 1] ?? "";
  return SENSITIVE_FILE_PATTERNS.some((pattern) => pattern.test(name));
}

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f-\u009f]/;

/** Chemin dans le projet : relatif, normalisé, sans `..`, `.`, `\`, segment vide ni caractère de contrôle. */
function pathProblem(path: string): string | null {
  if (path.length === 0 || path.length > MAX_DELIVERABLE_PATH_LENGTH) {
    return `Le chemin fait de 1 à ${MAX_DELIVERABLE_PATH_LENGTH} caractères.`;
  }
  if (CONTROL_CHARACTER.test(path)) return "Le chemin ne contient aucun caractère de contrôle.";
  if (path.includes("\\")) return "Le chemin utilise « / » comme séparateur.";
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path))
    return "Le chemin doit être relatif au projet.";
  if (path.split("/").some((segment) => segment === "" || segment === "." || segment === "..")) {
    return "Le chemin doit rester dans le projet (ni « . », ni « .. », ni segment vide).";
  }
  if (isSensitiveDeliverablePath(path))
    return "Ce fichier est sensible : il n'est jamais un livrable.";
  return null;
}

// Marques bidirectionnelles et caractères de largeur nulle : invisibles, ils maquilleraient un titre.
const INVISIBLE_FORMATTING = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;
const CONTROL_RUNS = /[\u0000-\u001f\u007f-\u009f\s]+/g;

/** Titre affichable : texte brut sur une ligne, borné ; sans titre, le nom du fichier. */
function neutralizeTitle(raw: string, path: string): string {
  const cleaned = raw.replace(INVISIBLE_FORMATTING, "").replace(CONTROL_RUNS, " ").trim();
  if (cleaned === "") return fileName(path);
  if (cleaned.length <= MAX_DELIVERABLE_TITLE_LENGTH) return cleaned;
  let end = MAX_DELIVERABLE_TITLE_LENGTH;
  // Ne pas couper une paire de substitution en deux.
  const last = cleaned.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return cleaned.slice(0, end).trimEnd();
}

/**
 * Construit un livrable à partir d'une entrée NON FIABLE (la liste vient du bridge, relayée par un
 * navigateur) : forme stricte, chemin dans le projet et non sensible, taille entière positive ou
 * nulle, origine connue, titre neutralisé, type recalculé depuis l'extension.
 */
export function createDeliverable(input: unknown): Result<Deliverable, OrganisationError> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return invalid("deliverable", "Un livrable est un objet.");
  }
  const fields = input as Record<string, unknown>;
  const extra = Object.keys(fields).find((key) => !REPORT_FIELDS.has(key));
  if (extra !== undefined) {
    return invalid(extra, "Champ inconnu : un livrable ne porte que des métadonnées.");
  }
  const { path, title, bytes, origin } = fields;
  if (typeof path !== "string") return invalid("path", "Le chemin est du texte.");
  const problem = pathProblem(path);
  if (problem !== null) return invalid("path", problem);
  if (typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 0) {
    return invalid("bytes", "La taille est un entier positif ou nul.");
  }
  if (typeof origin !== "string" || !(DELIVERABLE_ORIGINS as readonly string[]).includes(origin)) {
    return invalid("origin", "L'origine est « created » ou « declared ».");
  }
  if (title !== undefined && typeof title !== "string") {
    return invalid("title", "Le titre est du texte.");
  }
  return ok({
    path,
    kind: deliverableKindOf(path),
    title: neutralizeTitle(title ?? "", path),
    bytes,
    origin: origin as DeliverableOrigin,
  });
}

/**
 * Livrables retenus d'une liste non fiable : les entrées invalides sont IGNORÉES une à une (la fin
 * de tâche ne doit jamais être refusée à cause de métadonnées), un chemin n'apparaît qu'une fois
 * (`declared` l'emporte sur `created`, sinon la première occurrence) et la liste est bornée.
 */
export function selectDeliverables(inputs: unknown): Deliverable[] {
  if (!Array.isArray(inputs)) return [];
  const byPath = new Map<string, Deliverable>();
  for (const input of inputs) {
    const created = createDeliverable(input);
    if (!created.ok) continue;
    const known = byPath.get(created.value.path);
    if (!known || (known.origin === "created" && created.value.origin === "declared")) {
      byPath.set(created.value.path, created.value);
    }
  }
  return [...byPath.values()].slice(0, MAX_DELIVERABLES_PER_TASK);
}
