import { MAX_NAME_LENGTH } from "./entity";
import { conflict, invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Outil (#116) : connecteur (serveur MCP), plugin local ou navigateur, rattaché à une entreprise et
// référencé par son identifiant dans les accès des bureaux et des agents (`tool-access.ts`). Un
// outil ne porte JAMAIS de secret : ni variable d'environnement, ni en-tête, ni jeton, ni identifiants
// dans l'URL. Les secrets restent sur l'ordinateur de l'utilisateur, côté bridge (#117/#118).

export type ToolKind = "connector" | "plugin" | "browser";
export type ToolTransport = "stdio" | "http" | "sse";

export const TOOL_KINDS = ["connector", "plugin", "browser"] as const satisfies readonly ToolKind[];
export const TOOL_TRANSPORTS = ["stdio", "http", "sse"] as const satisfies readonly ToolTransport[];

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

/**
 * Limite assumée : un secret placé dans le CHEMIN de l'URL (`/mcp/abc123`) est indétectable (rien ne
 * le distingue d'un segment ordinaire) ; seuls les identifiants, la query et le fragment sont vérifiés.
 */

/** Nom de paramètre ou d'option qui désigne un secret (jeton, clé, mot de passe, signature…). */
const SECRET_NAME = /token|key|secret|passw|pwd|auth|bearer|credential|sig(?:nature)?$/i;
/**
 * Secret dans une ligne de commande, détection par mots entiers (« tokenizer-mcp » n'en est pas un) :
 * - option dont un mot est un nom de secret : `--token x`, `--api-key=x`, `-password x` ;
 * - affectation d'environnement : `GITHUB_TOKEN=x`, `token=x` ;
 * - jeton connu en argument positionnel (GitHub, OpenAI/Anthropic `sk-`, Slack, AWS, GitLab) ;
 * - en-tête d'autorisation : `Authorization:`, `Bearer x`, `Basic x`.
 * C'est un filet, pas une garantie : un secret sans forme reconnaissable passerait.
 */
const SECRET_WORD = "(?:token|api[_-]?key|apikey|secret|passw(?:or)?d|pwd|credential|bearer)";
const SECRET_IN_COMMAND = new RegExp(
  [
    `(?:^|\\s)--?(?:[\\w]+[-_])*${SECRET_WORD}(?:[-_][\\w]+)*(?=[=\\s]|$)`,
    `(?:^|\\s)(?:[A-Za-z0-9]+_)*${SECRET_WORD}(?:_[A-Za-z0-9]+)*=`,
    "(?:^|[\\s=:])(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|glpat-[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{10,}|xox[abprs]-[A-Za-z0-9-]{6,}|AKIA[0-9A-Z]{12,})",
    "(?:^|[\\s])authorization\\s*:",
    "(?:^|[\\s=:])(?:bearer|basic)\\s+\\S",
  ].join("|"),
  "i",
);
/** Métacaractères de shell : refusés, la commande est lancée par le bridge, jamais interprétée par un shell. */
const SHELL_METACHARACTERS = /[;|&$`<>\n\r]/;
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
  if (SHELL_METACHARACTERS.test(command)) {
    return field(
      "command",
      "La commande ne doit contenir aucun caractère de shell (; | & $ ` < >) : c'est un programme et ses arguments.",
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

/**
 * Chemin d'un plugin local : RELATIF et sans segment `..`. Le bridge confine déjà tout chemin sous sa
 * racine d'espaces de travail ; un chemin absolu (ou `~`, lecteur Windows, UNC) permettrait à l'app
 * web de désigner n'importe quel dossier de l'ordinateur, et `..` d'en sortir. Un nom de dossier qui
 * contient deux points (`mon..plugin`) reste permis : seul le segment `..` entier est refusé.
 */
function validatePath(raw: string): Result<string, OrganisationError> {
  const path = raw.trim();
  if (path === "" || path.length > MAX_PATH_LENGTH || CONTROL_CHARACTERS.test(path)) {
    return field(
      "path",
      `Le chemin doit tenir sur une ligne, de 1 à ${MAX_PATH_LENGTH} caractères.`,
    );
  }
  const absolute = /^(?:[\\/~]|[A-Za-z]:)/.test(path);
  if (absolute || path.split(/[\\/]/).includes("..")) {
    return field("path", "Le chemin doit être relatif au dossier des plugins, sans « .. ».");
  }
  return ok(path);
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
  // Un fragment n'est jamais envoyé au serveur : il ne sert qu'à porter un jeton (`#access_token=…`).
  if (url.hash !== "") return refusal("L'URL ne doit pas contenir de fragment (#…).");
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
