import {
  CLAUDE_CONNECTOR_ADD_FAILURE_REASONS,
  CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS,
  CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS,
  CLAUDE_CONNECTOR_SCOPES,
  CLAUDE_CONNECTOR_STATUSES,
  CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS,
  CLAUDE_CONNECTOR_TRANSPORTS,
  MAX_CLAUDE_CONNECTORS,
  MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH,
  MAX_TOOL_URL_LENGTH,
  TOOL_CONTROL_CHARACTERS,
  isClaudeConnectorName,
  type ClaudeConnector,
  type ClaudeConnectorDraft,
} from "@open-space/shared/domain";
import type {
  ClaudeConnectorsBridge,
  ClaudeConnectorsList,
  ConnectorAddOutcome,
  ConnectorRemoveOutcome,
  ConnectorTrustOutcome,
  ConnectorsNotice,
} from "../application/claude-connectors-bridge";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

/**
 * Délai d'attente d'une réponse à `connector.add` / `connector.remove` : l'accord se donne sur
 * l'ordinateur (le bridge répond lui-même `timeout` quand il expire), le site n'attend donc pas moins.
 */
export const ANSWER_TIMEOUT_MS = 180_000;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isOneOf = <T extends string>(value: unknown, values: readonly T[]): value is T =>
  typeof value === "string" && (values as readonly string[]).includes(value);

const DIRECTION_CHARACTERS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

/** Texte affiché tel quel : non vide, borné, sans caractère de contrôle ni de direction ; sinon omis. */
const bounded = (value: unknown, max: number): string | undefined =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= max &&
  !TOOL_CONTROL_CHARACTERS.test(value) &&
  !DIRECTION_CHARACTERS.test(value)
    ? value
    : undefined;

/**
 * Un connecteur de la liste, recopié champ par champ (valeurs NON fiables : le texte sera affiché
 * tel quel). Les règles d'invariant sont celles du shared kernel : seule la portée `user` se retire,
 * un connecteur claude.ai a le transport `claudeai` et seulement lui. `null` si le connecteur est illisible.
 */
function toConnector(value: unknown): ClaudeConnector | null {
  if (!isObject(value)) return null;
  const { name, scope, status, transport, removable } = value;
  if (!isClaudeConnectorName(name)) return null;
  if (!isOneOf(scope, CLAUDE_CONNECTOR_SCOPES)) return null;
  if (!isOneOf(status, CLAUDE_CONNECTOR_STATUSES)) return null;
  if (!isOneOf(transport, CLAUDE_CONNECTOR_TRANSPORTS)) return null;
  if (removable !== (scope === "user")) return null;
  if ((scope === "claudeai") !== (transport === "claudeai")) return null;
  // `autoAllowed` (#297, v28) : booléen seulement, jamais vrai pour un connecteur géré ; absent d'un bridge v27.
  const base = {
    name,
    status,
    ...(typeof value.autoAllowed === "boolean" && {
      autoAllowed: value.autoAllowed && scope !== "managed",
    }),
  };
  if (scope === "claudeai") {
    return { ...base, scope, removable: false, transport: "claudeai" };
  }
  const program = bounded(value.program, MAX_CLAUDE_CONNECTOR_PROGRAM_LENGTH);
  const url = bounded(value.url, MAX_TOOL_URL_LENGTH);
  const endpoint =
    transport === "stdio"
      ? { transport: "stdio" as const, ...(program !== undefined && { program }) }
      : { transport: transport as "http" | "sse", ...(url !== undefined && { url }) };
  return scope === "user"
    ? { ...base, scope, removable: true, ...endpoint }
    : { ...base, scope, removable: false, ...endpoint };
}

function toList(m: ChannelMessage): ClaudeConnectorsList | null {
  if (m.state === "unavailable") return { state: "unavailable" };
  if (m.state !== "ok" || !Array.isArray(m.connectors) || typeof m.truncated !== "boolean") {
    return null;
  }
  const connectors: ClaudeConnector[] = [];
  const seen = new Set<string>();
  let omitted = m.truncated;
  for (const raw of m.connectors) {
    const connector = toConnector(raw);
    if (!connector || seen.has(connector.name) || connectors.length >= MAX_CLAUDE_CONNECTORS) {
      omitted = true;
      continue;
    }
    seen.add(connector.name);
    connectors.push(connector);
  }
  return { state: "ok", connectors, truncated: omitted };
}

/** Message du bridge → notification, champ par champ ; `null` si le message ne nous concerne pas ou est illisible. */
export function toConnectorsNotice(m: ChannelMessage): ConnectorsNotice | null {
  switch (m.type) {
    case "connectors.listed": {
      const list = toList(m);
      return list ? { type: "listed", list } : null;
    }
    case "connector.login_started":
      return isClaudeConnectorName(m.name) ? { type: "login_started", name: m.name } : null;
    case "connector.login_failed": {
      if (!isClaudeConnectorName(m.name)) return null;
      const reason = isOneOf(m.reason, CLAUDE_CONNECTOR_LOGIN_FAILURE_REASONS)
        ? m.reason
        : "failed";
      return { type: "login_failed", name: m.name, reason };
    }
    default:
      return null;
  }
}

export interface BridgeClaudeConnectorsOptions {
  readonly timeoutMs?: number;
  /** Identifiant de demande (`[A-Za-z0-9_-]{1,64}`) ; aléatoire par défaut. */
  readonly newRequestId?: () => string;
}

type Settle<T> = (outcome: T) => void;

/**
 * Couche anti-corruption : les connecteurs de Claude Code, vus à travers le canal vers le bridge
 * (`connectors.list`, `connector.add`, `connector.login`, `connector.remove` et leurs réponses). Une
 * réponse à `add` / `remove` est reconnue à son `requestId` ; un message rejoué est ignoré. Aucune
 * valeur secrète ne transite : le brouillon est recopié champ par champ, les clés se saisissent sur
 * l'ordinateur.
 */
export class BridgeClaudeConnectors implements ClaudeConnectorsBridge {
  private readonly timeoutMs: number;
  private readonly newRequestId: () => string;

  constructor(
    private readonly channel: ChannelLike,
    options: BridgeClaudeConnectorsOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? ANSWER_TIMEOUT_MS;
    this.newRequestId = options.newRequestId ?? (() => globalThis.crypto.randomUUID());
  }

  list(refresh = false): boolean {
    return this.channel.post({ type: "connectors.list", ...(refresh && { refresh: true }) });
  }

  login(name: string): boolean {
    return this.channel.post({ type: "connector.login", name });
  }

  add(draft: ClaudeConnectorDraft): Promise<ConnectorAddOutcome> {
    const connector: ClaudeConnectorDraft =
      draft.transport === "stdio"
        ? { name: draft.name, transport: "stdio", command: draft.command }
        : { name: draft.name, transport: draft.transport, url: draft.url };
    return this.request<ConnectorAddOutcome>(
      (requestId) => ({ type: "connector.add", requestId, connector }),
      (m, settle) => {
        if (m.type === "connector.added" && isClaudeConnectorName(m.name)) {
          settle({ ok: true, name: m.name });
        } else if (m.type === "connector.add_failed") {
          const reason = isOneOf(m.reason, CLAUDE_CONNECTOR_ADD_FAILURE_REASONS)
            ? m.reason
            : "failed";
          settle({ ok: false, reason });
        }
      },
    );
  }

  remove(name: string): Promise<ConnectorRemoveOutcome> {
    return this.request<ConnectorRemoveOutcome>(
      (requestId) => ({ type: "connector.remove", requestId, name }),
      (m, settle) => {
        if (m.type === "connector.removed" && isClaudeConnectorName(m.name)) {
          settle({ ok: true, name: m.name });
        } else if (m.type === "connector.remove_failed") {
          const reason = isOneOf(m.reason, CLAUDE_CONNECTOR_REMOVE_FAILURE_REASONS)
            ? m.reason
            : "failed";
          settle({ ok: false, reason });
        }
      },
    );
  }

  /** `connector.trust` ne porte pas d'identifiant de demande : la réponse se reconnaît à son nom. */
  trust(name: string, trusted: boolean): Promise<ConnectorTrustOutcome> {
    return this.request<ConnectorTrustOutcome>(
      () => ({ type: "connector.trust", name, trusted }),
      (m, settle) => {
        if (m.name !== name) return;
        if (m.type === "connector.trusted" && typeof m.trusted === "boolean") {
          settle({ ok: true, name, trusted: m.trusted });
        } else if (m.type === "connector.trust_failed") {
          const reason = isOneOf(m.reason, CLAUDE_CONNECTOR_TRUST_FAILURE_REASONS)
            ? m.reason
            : "failed";
          settle({ ok: false, reason });
        }
      },
      (m) => m.type === "connector.trusted" || m.type === "connector.trust_failed",
    );
  }

  subscribe(listener: (notice: ConnectorsNotice) => void): () => void {
    return this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") return listener({ type: "unlinked" });
      // Un message rejoué est ancien : jamais une liste fraîche ni le résultat d'une connexion.
      if (signal.replayed) return;
      const notice = toConnectorsNotice(signal.message);
      if (notice) listener(notice);
    });
  }

  /** Une demande avec réponse : se clôt seule (réponse, erreur, lien perdu ou délai) et retire son écoute. */
  private request<T extends { ok: boolean }>(
    message: (requestId: string) => ChannelMessage,
    onAnswer: (m: ChannelMessage, settle: Settle<T>) => void,
    /** Reconnaît une réponse sans `requestId` (`connector.trust`) ; par défaut, l'identifiant de demande. */
    isAnswer?: (m: ChannelMessage) => boolean,
  ): Promise<T> {
    const requestId = this.newRequestId();
    const failure = (reason: string) => ({ ok: false, reason }) as unknown as T;
    return new Promise<T>((resolve) => {
      let unsubscribe: () => void = () => undefined;
      const timer = setTimeout(() => settle(failure("no_answer")), this.timeoutMs);
      const settle: Settle<T> = (outcome) => {
        clearTimeout(timer);
        unsubscribe();
        resolve(outcome);
      };
      unsubscribe = this.channel.subscribe((signal) => {
        if (signal.type === "unlinked") return settle(failure("not_linked"));
        if (signal.replayed) return;
        if (isAnswer ? !isAnswer(signal.message) : signal.message.requestId !== requestId) return;
        if (signal.message.type === "error") return settle(failure("failed"));
        onAnswer(signal.message, settle);
      });
      if (!this.channel.post(message(requestId))) settle(failure("not_linked"));
    });
  }
}
