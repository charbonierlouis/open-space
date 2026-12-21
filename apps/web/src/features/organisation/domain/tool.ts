import {
  ABSOLUTE_TOOL_PATH_PATTERN,
  BROWSER_TOOL_ID,
  MAX_COMPANY_TOOLS,
  MAX_TOOL_ID_LENGTH,
  MAX_TOOL_NAME_LENGTH,
  MAX_TOOL_PATH_LENGTH,
  PARENT_PATH_SEGMENT,
  TOOL_CONTROL_CHARACTERS,
  TOOL_ID_PATTERN,
  TOOL_KINDS,
  TOOL_PATH_SEPARATOR,
  TOOL_TRANSPORTS,
  type ToolKind,
  type ToolTransport,
} from "@open-space/shared/domain";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Outil (#116) : plugin local ou navigateur, rattaché à une entreprise et référencé par son
// identifiant dans les accès des bureaux et des agents (`tool-access.ts`). Depuis #290, les connecteurs
// MCP ne sont plus des outils de l'entreprise : ils viennent de Claude Code (`claude-connector-draft.ts`).
// Un outil ne porte JAMAIS de secret ; les lignes `connector` encore en base sont ignorées (D8).

// Les types et constantes de validation sont ceux du shared kernel : le bridge applique les mêmes.
export {
  BROWSER_TOOL_ID,
  MAX_COMPANY_TOOLS,
  MAX_TOOL_ID_LENGTH,
  TOOL_ID_PATTERN,
  TOOL_KINDS,
  TOOL_TRANSPORTS,
  type ToolKind,
  type ToolTransport,
};

/**
 * Outil de l'entreprise. Champs selon le type : plugin (`path`), navigateur (aucun). Liste fermée :
 * aucun champ secret n'existe.
 */
export interface ToolRef {
  readonly id: string;
  readonly kind: ToolKind;
  readonly name: string;
  readonly path?: string;
}

/** Les seuls champs d'un outil (le schéma SQL, le DTO et les schémas d'API n'en ont pas d'autre). */
export const TOOL_FIELDS = ["id", "kind", "name", "path"] as const;

/** Copie d'un outil : une affectation ne partage aucun objet avec le catalogue de l'entreprise. */
export const copyTool = (tool: ToolRef): ToolRef => ({ ...tool });

/**
 * Saisie d'un outil : `id` facultatif (dérivé du nom). `transport`, `url` et `command` n'ont plus de
 * sens pour un outil (#290) : présents, ils sont refusés.
 */
export interface ToolDraft {
  readonly id?: string;
  readonly kind: ToolKind;
  readonly name: string;
  readonly transport?: ToolTransport;
  readonly url?: string;
  readonly command?: string;
  readonly path?: string;
}

/** Slug d'un nom : accents retirés, minuscules, tout le reste en tirets simples. */
export function slugifyToolName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_TOOL_ID_LENGTH)
    .replace(/-+$/g, "");
}

/**
 * Limite assumée : un secret placé dans le CHEMIN de l'URL (`/mcp/abc123`) est indétectable (rien ne
 * le distingue d'un segment ordinaire) ; seuls les identifiants, la query et le fragment sont vérifiés.
 */

const field = (name: string, message: string) => invalid(name, message);

function validateId(draft: ToolDraft): Result<string, OrganisationError> {
  if (draft.kind === "browser") {
    return draft.id === undefined || draft.id === BROWSER_TOOL_ID
      ? ok(BROWSER_TOOL_ID)
      : field("id", `L'identifiant du navigateur est toujours « ${BROWSER_TOOL_ID} ».`);
  }
  const id = draft.id ?? slugifyToolName(draft.name);
  // Le slug du navigateur lui est réservé : un connecteur ou un plugin ne le prend pas.
  if (id === BROWSER_TOOL_ID) {
    return field("id", `L'identifiant « ${BROWSER_TOOL_ID} » est réservé au navigateur.`);
  }
  if (id.length > MAX_TOOL_ID_LENGTH || !TOOL_ID_PATTERN.test(id)) {
    return field(
      "id",
      `L'identifiant doit être un slug (lettres minuscules, chiffres et tirets) de 1 à ${MAX_TOOL_ID_LENGTH} caractères.`,
    );
  }
  return ok(id);
}

function validateName(raw: string): Result<string, OrganisationError> {
  const name = raw.trim();
  return name.length < 1 || name.length > MAX_TOOL_NAME_LENGTH
    ? field("name", `Le nom doit contenir de 1 à ${MAX_TOOL_NAME_LENGTH} caractères.`)
    : ok(name);
}

/**
 * Chemin d'un plugin local : RELATIF et sans segment `..`. Le bridge confine déjà tout chemin sous sa
 * racine d'espaces de travail ; un chemin absolu (ou `~`, lecteur Windows, UNC) permettrait à l'app
 * web de désigner n'importe quel dossier de l'ordinateur, et `..` d'en sortir. Un nom de dossier qui
 * contient deux points (`mon..plugin`) reste permis : seul le segment `..` entier est refusé.
 */
function validatePath(raw: string): Result<string, OrganisationError> {
  const path = raw.trim();
  if (path === "" || path.length > MAX_TOOL_PATH_LENGTH || TOOL_CONTROL_CHARACTERS.test(path)) {
    return field(
      "path",
      `Le chemin doit tenir sur une ligne, de 1 à ${MAX_TOOL_PATH_LENGTH} caractères.`,
    );
  }
  const absolute = ABSOLUTE_TOOL_PATH_PATTERN.test(path);
  if (absolute || path.split(TOOL_PATH_SEPARATOR).includes(PARENT_PATH_SEGMENT)) {
    return field("path", "Le chemin doit être relatif au dossier des plugins, sans « .. ».");
  }
  return ok(path);
}

/** Refuse un champ qui n'a pas de sens pour ce type d'outil. */
function forbid(draft: ToolDraft, names: readonly (keyof ToolDraft)[]) {
  const present = names.find((name) => draft[name] !== undefined);
  return present === undefined
    ? null
    : field(present, "Ce champ ne s'applique pas à ce type d'outil.");
}

function validateConnection(
  draft: ToolDraft,
): Result<Omit<ToolRef, "id" | "name" | "kind">, OrganisationError> {
  switch (draft.kind) {
    case "browser":
      return forbid(draft, ["transport", "url", "command", "path"]) ?? ok({});
    case "plugin": {
      const refused = forbid(draft, ["transport", "url", "command"]);
      if (refused) return refused;
      const path = validatePath(draft.path ?? "");
      return path.ok ? ok({ path: path.value }) : path;
    }
  }
}

/**
 * Valide une saisie et construit l'outil, champ par champ : un champ en trop (jeton, `env`,
 * `headers`…) n'est jamais recopié.
 */
export function createTool(draft: ToolDraft): Result<ToolRef, OrganisationError> {
  if (!TOOL_KINDS.includes(draft.kind)) return field("kind", "Type d'outil inconnu.");
  const name = validateName(draft.name);
  if (!name.ok) return name;
  const id = validateId(draft);
  if (!id.ok) return id;
  const connection = validateConnection(draft);
  if (!connection.ok) return connection;
  return ok({ id: id.value, kind: draft.kind, name: name.value, ...connection.value });
}

/**
 * Ajoute un outil à ceux de l'entreprise : identifiant unique (donc un seul navigateur) et au plus
 * `MAX_COMPANY_TOOLS` outils.
 */
export function addTool(
  existing: readonly ToolRef[],
  draft: ToolDraft,
): Result<ToolRef, OrganisationError> {
  const tool = createTool(draft);
  if (!tool.ok) return tool;
  if (existing.some((other) => other.id === tool.value.id)) {
    return conflict("tool_exists", `Un outil « ${tool.value.id} » existe déjà dans l'entreprise.`);
  }
  if (existing.length >= MAX_COMPANY_TOOLS) {
    return field("tools", `Une entreprise a au plus ${MAX_COMPANY_TOOLS} outils.`);
  }
  return ok(tool.value);
}
