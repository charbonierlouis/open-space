import {
  BROWSER_TOOL_ID,
  MAX_TOOL_ID_LENGTH,
  TOOL_ID_PATTERN,
  TOOL_TRANSPORTS,
  type ClaudeConnectorDraft,
  type ToolTransport,
} from "@open-space/shared/domain";
import { validateConnectorCommand, validateConnectorUrl } from "./connector-rules";
import { invalid, type OrganisationError } from "./errors";
import { ok, type Result } from "./result";

// Brouillon d'ajout d'un connecteur à Claude Code (#290) : ce que le site envoie par `connector.add`.
// Les règles sont celles du shared kernel (`tools.ts`), que le bridge applique à l'identique ; AUCUN
// secret n'est saisi ici (clés et variables d'environnement se saisissent SUR L'ORDINATEUR, dans
// l'accord local). Le nom est celui du serveur dans Claude Code.

/** Les seuls champs d'un brouillon (aucun champ de secret n'existe). */
export const CONNECTOR_DRAFT_FIELDS = ["name", "transport", "command", "url"] as const;

/** Saisie du formulaire, à valider par `createClaudeConnectorDraft`. */
export interface ConnectorDraftInput {
  readonly name: string;
  readonly transport?: ToolTransport;
  readonly url?: string;
  readonly command?: string;
}

const NAME_MESSAGE = `Le nom doit être un slug (lettres minuscules, chiffres et tirets) de 1 à ${MAX_TOOL_ID_LENGTH} caractères.`;

function validateName(raw: string): Result<string, OrganisationError> {
  const name = raw.trim();
  if (name.length < 1 || name.length > MAX_TOOL_ID_LENGTH || !TOOL_ID_PATTERN.test(name)) {
    return invalid("name", NAME_MESSAGE);
  }
  return name === BROWSER_TOOL_ID
    ? invalid("name", `Le nom « ${BROWSER_TOOL_ID} » est réservé au navigateur.`)
    : ok(name);
}

const forbid = (input: ConnectorDraftInput, names: readonly ("url" | "command")[]) => {
  const present = names.find((name) => input[name] !== undefined);
  return present === undefined
    ? null
    : invalid(present, "Ce champ ne s'applique pas à ce transport.");
};

/**
 * Valide la saisie et construit le brouillon, champ par champ : un champ en trop (jeton, `env`,
 * `headers`…) n'est jamais recopié.
 */
export function createClaudeConnectorDraft(
  input: ConnectorDraftInput,
): Result<ClaudeConnectorDraft, OrganisationError> {
  const name = validateName(input.name);
  if (!name.ok) return name;
  const { transport } = input;
  if (transport === undefined || !TOOL_TRANSPORTS.includes(transport)) {
    return invalid("transport", "Le transport doit être stdio, http ou sse.");
  }
  if (transport === "stdio") {
    const refused = forbid(input, ["url"]);
    if (refused) return refused;
    const command = validateConnectorCommand(input.command ?? "");
    return command.ok ? ok({ name: name.value, transport, command: command.value }) : command;
  }
  const refused = forbid(input, ["command"]);
  if (refused) return refused;
  const url = validateConnectorUrl(input.url ?? "");
  return url.ok ? ok({ name: name.value, transport, url: url.value }) : url;
}
