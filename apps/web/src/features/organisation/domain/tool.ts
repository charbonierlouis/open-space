import { MAX_NAME_LENGTH } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Outil (#116) : connecteur (serveur MCP), plugin local ou navigateur, rattaché à une entreprise et
// référencé par son identifiant dans les accès des bureaux et des agents (`tool-access.ts`). Un
// outil ne porte JAMAIS de secret : ni variable d'environnement, ni en-tête, ni jeton, ni identifiants
// dans l'URL. Les secrets restent sur l'ordinateur de l'utilisateur, côté bridge (#117/#118).

export type ToolKind = "connector" | "plugin" | "browser";
export type ToolTransport = "stdio" | "http" | "sse";

export const TOOL_KINDS: readonly ToolKind[] = ["connector", "plugin", "browser"];
export const TOOL_TRANSPORTS: readonly ToolTransport[] = ["stdio", "http", "sse"];

/** Identifiant (et unique instance) de l'outil « navigateur » (#119). */
export const BROWSER_TOOL_ID = "browser";
export const MAX_TOOL_ID_LENGTH = 40;
export const MAX_COMPANY_TOOLS = 50;
const MAX_COMMAND_LENGTH = 300;
const MAX_PATH_LENGTH = 300;
const MAX_URL_LENGTH = 500;

/** Slug : minuscules et chiffres séparés par des tirets simples. */
export const TOOL_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Outil de l'entreprise. Champs selon le type : connecteur `stdio` (`command`), `http` / `sse`
 * (`url`), plugin (`path`), navigateur (aucun). Liste fermée : aucun champ secret n'existe.
 */
export interface ToolRef {
  readonly id: string;
  readonly kind: ToolKind;
  readonly name: string;
  readonly transport?: ToolTransport;
  readonly url?: string;
  readonly command?: string;
  readonly path?: string;
}

/** Les seuls champs d'un outil (le schéma SQL, le DTO et les schémas d'API n'en ont pas d'autre). */
export const TOOL_FIELDS = ["id", "kind", "name", "transport", "url", "command", "path"] as const;

/** Copie d'un outil : une affectation ne partage aucun objet avec le catalogue de l'entreprise. */
export const copyTool = (tool: ToolRef): ToolRef => ({ ...tool });

/** Saisie d'un outil : `id` facultatif (dérivé du nom). */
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

/** Nom de paramètre ou d'option qui désigne un secret (jeton, clé, mot de passe, signature…). */
const SECRET_NAME = /token|key|secret|passw|pwd|auth|bearer|credential|sig(?:nature)?$/i;
/** Option ou affectation de secret dans une ligne de commande : `--token x`, `API_KEY=x`. */
const SECRET_IN_COMMAND =
  /(?:^|[\s;])(?:--?)?[\w.-]*(?:token|api[_-]?key|secret|passw(?:or)?d|pwd|bearer|credential)[\w.-]*(?:=|\s+\S)/i;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const LOCAL_HOSTS: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

const field = (name: string, message: string) => invalid(name, message);

function validateId(draft: ToolDraft): Result<string, OrganisationError> {
  if (draft.kind === "browser") {
    return draft.id === undefined || draft.id === BROWSER_TOOL_ID
      ? ok(BROWSER_TOOL_ID)
      : field("id", `L'identifiant du navigateur est toujours « ${BROWSER_TOOL_ID} ».`);
  }
  const id = draft.id ?? slugifyToolName(draft.name);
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
  return name.length < 1 || name.length > MAX_NAME_LENGTH
    ? field("name", `Le nom doit contenir de 1 à ${MAX_NAME_LENGTH} caractères.`)
    : ok(name);
}

function validateCommand(raw: string): Result<string, OrganisationError> {
  const command = raw.trim();
  if (command === "" || command.length > MAX_COMMAND_LENGTH || CONTROL_CHARACTERS.test(command)) {
    return field(
      "command",
      `La commande doit tenir sur une ligne, de 1 à ${MAX_COMMAND_LENGTH} caractères.`,
    );
  }
  if (SECRET_IN_COMMAND.test(command)) {
    return field(
      "command",
      "La commande ne doit contenir aucun secret (jeton, clé, mot de passe) : ils restent sur votre ordinateur.",
    );
  }
  return ok(command);
}

function validatePath(raw: string): Result<string, OrganisationError> {
  const path = raw.trim();
  return path === "" || path.length > MAX_PATH_LENGTH || CONTROL_CHARACTERS.test(path)
    ? field("path", `Le chemin doit tenir sur une ligne, de 1 à ${MAX_PATH_LENGTH} caractères.`)
    : ok(path);
}

function validateUrl(raw: string): Result<string, OrganisationError> {
  const refusal = (message: string) => field("url", message);
  const text = raw.trim();
  if (text.length > MAX_URL_LENGTH)
    return refusal(`L'URL ne doit pas dépasser ${MAX_URL_LENGTH} caractères.`);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return refusal("URL invalide.");
  }
  if (url.hostname === "") return refusal("URL invalide.");
  const secure = url.protocol === "https:";
  const local = url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
  if (!secure && !local) {
    return refusal("L'URL doit être en https (ou en http vers 127.0.0.1 ou localhost).");
  }
  if (url.username !== "" || url.password !== "") {
    return refusal("L'URL ne doit contenir aucun identifiant.");
  }
  for (const name of url.searchParams.keys()) {
    if (SECRET_NAME.test(name)) {
      return refusal("L'URL ne doit contenir aucun secret (jeton, clé) dans ses paramètres.");
    }
  }
  return ok(text);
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
    case "connector": {
      if (draft.transport === undefined || !TOOL_TRANSPORTS.includes(draft.transport)) {
        return field("transport", "Le transport doit être stdio, http ou sse.");
      }
      if (draft.transport === "stdio") {
        const refused = forbid(draft, ["url", "path"]);
        if (refused) return refused;
        const command = validateCommand(draft.command ?? "");
        return command.ok ? ok({ transport: "stdio", command: command.value }) : command;
      }
      const refused = forbid(draft, ["command", "path"]);
      if (refused) return refused;
      const url = validateUrl(draft.url ?? "");
      return url.ok ? ok({ transport: draft.transport, url: url.value }) : url;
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
