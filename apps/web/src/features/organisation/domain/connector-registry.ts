import { MAX_TOOL_NAME_LENGTH } from "@open-space/shared/domain";
import { createClaudeConnectorDraft, type ConnectorDraftInput } from "./claude-connector-draft";
import { slugifyToolName } from "./tool";

// Registre officiel MCP (#195) : une entrée décrit des serveurs distants (`remotes`) et/ou des
// paquets locaux (`packages`). C'est une donnée NON fiable : une entrée n'est proposée que si elle
// respecte les règles des outils (https, aucun identifiant ni secret dans l'adresse, nom valide) ;
// tout le reste est écarté. Pur : aucune requête, aucun accès technique.

/** En-tête demandé par un serveur distant (jamais sa valeur : le registre peut en contenir un exemple). */
export interface RegistryHeader {
  readonly name: string;
  readonly isRequired: boolean;
  readonly isSecret: boolean;
}

export interface RegistryRemote {
  /** `streamable-http` ou `sse` sont les seuls transports connectables ; le reste est écarté. */
  readonly type: string;
  readonly url: string;
  readonly headers: readonly RegistryHeader[];
}

export interface RegistryPackage {
  /** `npm`, `pypi`, `oci`… */
  readonly registryType: string;
  readonly identifier: string;
}

/** Entrée du registre, déjà recopiée champ par champ par l'adapter (dernière version active). */
export interface RegistryEntry {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly remotes: readonly RegistryRemote[];
  readonly packages: readonly RegistryPackage[];
}

/** Ce qu'on propose à l'utilisateur. Tout est du texte à afficher tel quel, jamais interprété. */
export type ConnectorSuggestion =
  /** Serveur distant https sans clé : suit le parcours de #194 (détection, puis OAuth). */
  | {
      readonly kind: "connectable";
      readonly name: string;
      readonly description: string;
      readonly url: string;
      readonly transport: "http" | "sse";
    }
  /** Serveur distant qui exige UNE clé secrète : « Avancé › Clé d'accès », sur l'ordinateur. */
  | {
      readonly kind: "key_required";
      readonly name: string;
      readonly description: string;
      readonly url: string;
      readonly transport: "http" | "sse";
      readonly headerName: string;
    }
  /** Seulement des paquets : « installation locale (Avancé) », pas connectable en un clic au MVP. */
  | {
      readonly kind: "local_install";
      readonly name: string;
      readonly description: string;
      readonly packages: readonly RegistryPackage[];
    };

/** Nombre maximal de suggestions renvoyées. */
export const MAX_REGISTRY_SUGGESTIONS = 10;
/** Longueur maximale de la description affichée (tronquée avec « … »). */
export const MAX_REGISTRY_DESCRIPTION_LENGTH = 200;
const MAX_PACKAGES = 5;
const MAX_PACKAGE_TYPE_LENGTH = 20;
const MAX_PACKAGE_IDENTIFIER_LENGTH = 100;
/** Nom d'en-tête HTTP (jeton) : lettres, chiffres et tirets seulement. */
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const WHITESPACE_OR_CONTROL = /[\u0000-\u001f\u007f\s]+/g;
/** Marques bidirectionnelles (U+202A-202E, U+2066-2069, U+200E/F) et largeur nulle (U+200B-200D, U+FEFF) : retirées. */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

const clean = (text: string) =>
  text.replace(INVISIBLE, "").replace(WHITESPACE_OR_CONTROL, " ").trim();

/**
 * Hôte local, privé ou link-local : jamais proposé par le registre (une entrée ne doit pas pousser
 * l'ordinateur de l'utilisateur à contacter son réseau). `hostname` est celui de `URL`, déjà normalisé.
 */
function isLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || /\.(localhost|local|internal)$/.test(host)) return true;
  if (host.startsWith("[")) {
    const v6 = host.slice(1, -1);
    return (
      v6 === "::" ||
      v6 === "::1" ||
      v6.startsWith("::ffff:") ||
      /^f[cd]/.test(v6) ||
      /^fe[89ab]/.test(v6)
    );
  }
  const octets = host
    .match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
    ?.slice(1)
    .map(Number);
  if (octets === undefined) return false;
  const [a, b] = octets as [number, number];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

interface Candidate {
  readonly rank: number;
  readonly url: string;
  readonly transport: "http" | "sse";
  readonly headerName?: string;
}

const TRANSPORTS: Readonly<Record<string, "http" | "sse">> = {
  "streamable-http": "http",
  sse: "sse",
};

/**
 * Un serveur distant connectable : https, accepté par `createClaudeConnectorDraft` (donc sans identifiant ni secret),
 * sans gabarit `{variable}`. Les en-têtes facultatifs sont ignorés ; UN seul en-tête obligatoire,
 * secret, donne une clé d'accès ; tout autre besoin (en-tête obligatoire non secret, plusieurs
 * en-têtes) est hors de portée du MVP : écarté. `streamable-http` passe avant `sse`.
 */
function candidateOf(remote: RegistryRemote): Candidate | null {
  const transport = TRANSPORTS[remote.type];
  if (transport === undefined) return null;
  const url = remote.url.trim();
  if (/[{}]/.test(url) || !url.toLowerCase().startsWith("https://")) return null;
  const draft = createClaudeConnectorDraft({ name: "x", transport, url });
  if (!draft.ok || draft.value.transport === "stdio") return null;
  const accepted = draft.value.url;
  if (isLocalOrPrivateHost(new URL(accepted).hostname)) return null;
  const required = remote.headers.filter((header) => header.isRequired);
  const order = transport === "http" ? 0 : 1;
  if (required.length === 0) return { rank: order, url: accepted, transport };
  const [header] = required;
  if (required.length === 1 && header?.isSecret && HEADER_NAME.test(header.name)) {
    return { rank: 2 + order, url: accepted, transport, headerName: header.name };
  }
  return null;
}

function packagesOf(entry: RegistryEntry): RegistryPackage[] {
  const packages: RegistryPackage[] = [];
  for (const candidate of entry.packages) {
    const registryType = clean(candidate.registryType);
    const identifier = clean(candidate.identifier);
    if (registryType === "" || registryType.length > MAX_PACKAGE_TYPE_LENGTH) continue;
    if (identifier === "" || identifier.length > MAX_PACKAGE_IDENTIFIER_LENGTH) continue;
    packages.push({ registryType, identifier });
    if (packages.length === MAX_PACKAGES) break;
  }
  return packages;
}

/** Nom affiché : le titre s'il existe, sinon le nom du registre ; il doit donner un identifiant d'outil. */
function displayName(entry: RegistryEntry): string | null {
  for (const raw of [entry.title ?? "", entry.name]) {
    const name = clean(raw).slice(0, MAX_TOOL_NAME_LENGTH).trim();
    if (name !== "" && slugifyToolName(name) !== "") return name;
  }
  return null;
}

/**
 * Entrée du registre vers suggestion, ou `null` si elle est écartée : un serveur distant valide
 * (connectable, ou à clé d'accès), sinon une installation locale si elle a des paquets exploitables.
 */
export function suggestionFromRegistryEntry(entry: RegistryEntry): ConnectorSuggestion | null {
  const name = displayName(entry);
  if (name === null) return null;
  const description = truncate(clean(entry.description), MAX_REGISTRY_DESCRIPTION_LENGTH);
  const best = entry.remotes
    .map(candidateOf)
    .filter((candidate): candidate is Candidate => candidate !== null)
    .sort((a, b) => a.rank - b.rank)[0];
  if (best?.headerName !== undefined) {
    const { url, transport, headerName } = best;
    return { kind: "key_required", name, description, url, transport, headerName };
  }
  if (best !== undefined) {
    return { kind: "connectable", name, description, url: best.url, transport: best.transport };
  }
  const packages = packagesOf(entry);
  return packages.length === 0 ? null : { kind: "local_install", name, description, packages };
}

const KIND_ORDER: Readonly<Record<ConnectorSuggestion["kind"], number>> = {
  connectable: 0,
  key_required: 1,
  local_install: 2,
};

/**
 * Suggestions d'une réponse du registre : entrées écartées retirées, connectables d'abord (l'ordre du
 * registre est conservé à l'intérieur d'une sorte), dédoublonnées par nom (sans tenir compte de la
 * casse) et bornées à `MAX_REGISTRY_SUGGESTIONS`.
 */
export function suggestionsFromRegistry(entries: readonly RegistryEntry[]): ConnectorSuggestion[] {
  const seen = new Set<string>();
  return entries
    .map(suggestionFromRegistryEntry)
    .filter((suggestion): suggestion is ConnectorSuggestion => suggestion !== null)
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    .filter((suggestion) => {
      const key = suggestion.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_REGISTRY_SUGGESTIONS);
}

/**
 * Saisie du formulaire « Ajouter un connecteur » (#290) pour une suggestion : le nom du serveur (slug du
 * nom affiché), le transport et l'adresse. Une clé d'accès garde l'adresse (la clé se saisit sur
 * l'ordinateur, dans l'accord local). `null` pour une installation locale : rien à préremplir.
 */
export function connectorPrefillOf(suggestion: ConnectorSuggestion): ConnectorDraftInput | null {
  if (suggestion.kind === "local_install") return null;
  return {
    name: slugifyToolName(suggestion.name),
    transport: suggestion.transport,
    url: suggestion.url,
  };
}
