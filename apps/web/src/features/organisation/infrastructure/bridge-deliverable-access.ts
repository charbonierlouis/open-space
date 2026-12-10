import {
  DELIVERABLE_CHUNK_DATA_LENGTH,
  MAX_COMPILE_ERROR_LENGTH,
  MAX_COMPILED_COMPONENT_BYTES,
  MAX_DELIVERABLE_READ_BYTES,
  MAX_IMPORT_SPECIFIER_LENGTH,
  type DeliverableReadMode,
} from "@open-space/shared/domain";
import type {
  DeliverableAccess,
  DeliverableAccessError,
  DeliverableAccessReason,
  DeliverableLocation,
  DeliverableReadOptions,
} from "../application/deliverable-access";
import { err, ok, type Result } from "../domain/result";
import type { ChannelLike, ChannelMessage } from "./bridge-task-execution-link";

/** Sans nouvelle de l'ordinateur (ni réponse ni morceau) depuis ce délai : la demande échoue. */
export const DELIVERABLE_IDLE_TIMEOUT_MS = 60_000;

/** Nombre de morceaux d'un fichier de la taille maximale, plus un de marge : au-delà, le flux est faux. */
const MAX_CHUNKS =
  Math.ceil((Math.ceil(MAX_DELIVERABLE_READ_BYTES / 3) * 4) / DELIVERABLE_CHUNK_DATA_LENGTH) + 1;

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Raisons d'échec que le bridge peut donner ; toute autre devient `unreadable`. */
const BRIDGE_REASONS: ReadonlySet<string> = new Set<DeliverableAccessReason>([
  "invalid_request",
  "not_found",
  "outside_project",
  "sensitive",
  "not_a_file",
  "too_large",
  "unreadable",
  "superseded",
  "reveal_unavailable",
]);

/** Raisons qui n'ont de sens que pour une lecture `compiled` ; pour une lecture brute : `unreadable`. */
const COMPILE_REASONS: ReadonlySet<string> = new Set<DeliverableAccessReason>([
  "unsupported_import",
  "compile_error",
]);

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/g;

/**
 * Détail d'échec (`module`, `message`) venu du bridge, donc non fiable : une chaîne non vide d'au plus
 * `max` caractères, sans caractère de contrôle ; sinon `undefined`. Affiché en texte brut.
 */
function boundedText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string" || value.length > max) return undefined;
  const clean = value.replace(CONTROL_CHARACTERS, "");
  return clean === "" ? undefined : clean;
}

const CORRUPTED: DeliverableAccessError = { reason: "corrupted" };

/** Octets d'un morceau base64 (DTO non fiable), `null` s'il est invalide ou trop long. */
function decodeChunk(data: unknown): Uint8Array | null {
  if (typeof data !== "string" || data.length > DELIVERABLE_CHUNK_DATA_LENGTH) return null;
  if (data.length % 4 !== 0 || !BASE64.test(data)) return null;
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

interface ReadingState {
  total: number;
  bytes: number;
  readonly parts: Map<number, Uint8Array>;
}

interface PendingRead {
  readonly kind: "read";
  readonly mode: DeliverableReadMode;
  readonly onProgress: ((fraction: number) => void) | undefined;
  readonly settle: (result: Result<Uint8Array, DeliverableAccessError>) => void;
  state: ReadingState | null;
  timer: ReturnType<typeof setTimeout> | undefined;
}

interface PendingReveal {
  readonly kind: "reveal";
  readonly settle: (result: Result<void, DeliverableAccessError>) => void;
  timer: ReturnType<typeof setTimeout> | undefined;
}

type Pending = PendingRead | PendingReveal;

export interface BridgeDeliverableAccessOptions {
  /** Identifiant de demande conforme à `DELIVERABLE_REQUEST_ID_PATTERN` (UUID par défaut). */
  readonly newRequestId?: () => string;
}

/**
 * Couche anti-corruption : les fichiers de l'ordinateur, vus à travers le canal du bridge
 * (`deliverable.read` → `deliverable.chunk` / `deliverable.failed`, `deliverable.reveal` →
 * `deliverable.revealed` / `deliverable.failed`). Le contenu est réassemblé par `seq` et vérifié
 * (`total`, `bytes`, base64) ; une seule lecture à la fois, comme côté bridge (la plus récente
 * remplace l'autre : `superseded`). Rien ne passe par le serveur.
 */
export class BridgeDeliverableAccess implements DeliverableAccess {
  private readonly pending = new Map<string, Pending>();
  private unsubscribe: (() => void) | null = null;
  private readonly newRequestId: () => string;

  constructor(
    private readonly channel: ChannelLike,
    options: BridgeDeliverableAccessOptions = {},
  ) {
    this.newRequestId = options.newRequestId ?? (() => crypto.randomUUID());
  }

  read(
    location: DeliverableLocation,
    options: DeliverableReadOptions = {},
  ): Promise<Result<Uint8Array, DeliverableAccessError>> {
    // Une lecture à la fois : la précédente est abandonnée (le bridge fait de même de son côté).
    for (const [id, pending] of this.pending) {
      if (pending.kind === "read") this.finish(id, err({ reason: "superseded" }));
    }
    return this.request<Uint8Array>("deliverable.read", "read", location, options);
  }

  reveal(location: DeliverableLocation): Promise<Result<void, DeliverableAccessError>> {
    return this.request<void>("deliverable.reveal", "reveal", location);
  }

  private request<T>(
    type: "deliverable.read" | "deliverable.reveal",
    kind: "read" | "reveal",
    location: DeliverableLocation,
    options: DeliverableReadOptions = {},
  ): Promise<Result<T, DeliverableAccessError>> {
    const requestId = this.newRequestId();
    return new Promise((resolve) => {
      const settle = resolve as (result: Result<unknown, DeliverableAccessError>) => void;
      const pending: Pending =
        kind === "read"
          ? {
              kind,
              mode: options.mode ?? "raw",
              onProgress: options.onProgress,
              settle,
              state: null,
              timer: undefined,
            }
          : { kind, settle, timer: undefined };
      this.pending.set(requestId, pending);
      this.listen();
      const sent = this.channel.post({
        type,
        requestId,
        workingDirectory: location.workingDirectory,
        path: location.path,
        // `mode` n'est envoyé que pour `compiled` : un bridge plus ancien n'en veut pas.
        ...(kind === "read" && options.mode === "compiled" && { mode: "compiled" }),
      });
      if (!sent) {
        this.finish(requestId, err({ reason: "not_linked" }));
        return;
      }
      this.armTimer(requestId);
    });
  }

  private listen(): void {
    if (this.unsubscribe) return;
    this.unsubscribe = this.channel.subscribe((signal) => {
      if (signal.type === "unlinked") {
        for (const id of [...this.pending.keys()]) this.finish(id, err({ reason: "not_linked" }));
        return;
      }
      // Un message rejoué est ancien : jamais la réponse à une demande de cette session.
      if (signal.replayed) return;
      this.onMessage(signal.message);
    });
  }

  private armTimer(requestId: string): void {
    const pending = this.pending.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.timer = setTimeout(
      () => this.finish(requestId, err({ reason: "timeout" })),
      DELIVERABLE_IDLE_TIMEOUT_MS,
    );
  }

  private finish(
    requestId: string,
    result: Result<never, DeliverableAccessError> | Result<unknown, DeliverableAccessError>,
  ): void {
    const pending = this.pending.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(requestId);
    if (this.pending.size === 0) {
      this.unsubscribe?.();
      this.unsubscribe = null;
    }
    (pending.settle as (value: typeof result) => void)(result);
  }

  private onMessage(message: ChannelMessage): void {
    const requestId = message.requestId;
    if (typeof requestId !== "string") return;
    const pending = this.pending.get(requestId);
    if (!pending) return;
    switch (message.type) {
      case "deliverable.chunk":
        if (pending.kind === "read") this.onChunk(requestId, pending, message);
        return;
      case "deliverable.revealed":
        if (pending.kind === "reveal") this.finish(requestId, ok(undefined));
        return;
      case "deliverable.failed": {
        const compiled = pending.kind === "read" && pending.mode === "compiled";
        const isKnown =
          typeof message.reason === "string" &&
          (BRIDGE_REASONS.has(message.reason) || (compiled && COMPILE_REASONS.has(message.reason)));
        const reason = isKnown ? (message.reason as DeliverableAccessReason) : "unreadable";
        if (reason === "unsupported_import") {
          const specifier = boundedText(message.module, MAX_IMPORT_SPECIFIER_LENGTH);
          this.finish(
            requestId,
            err(specifier === undefined ? { reason } : { reason, module: specifier }),
          );
          return;
        }
        if (reason === "compile_error") {
          const text = boundedText(message.message, MAX_COMPILE_ERROR_LENGTH);
          this.finish(requestId, err(text === undefined ? { reason } : { reason, message: text }));
          return;
        }
        const bytes = message.bytes;
        const known =
          reason === "too_large" &&
          typeof bytes === "number" &&
          Number.isSafeInteger(bytes) &&
          bytes >= 0;
        this.finish(requestId, err(known ? { reason, bytes } : { reason }));
        return;
      }
      default:
        return;
    }
  }

  private onChunk(requestId: string, pending: PendingRead, message: ChannelMessage): void {
    const { seq, total, bytes } = message;
    const data = decodeChunk(message.data);
    const valid =
      data !== null &&
      Number.isSafeInteger(seq) &&
      Number.isSafeInteger(total) &&
      Number.isSafeInteger(bytes) &&
      (total as number) >= 1 &&
      (total as number) <= MAX_CHUNKS &&
      (seq as number) >= 0 &&
      (seq as number) < (total as number) &&
      (bytes as number) >= 0 &&
      (bytes as number) <=
        (pending.mode === "compiled" ? MAX_COMPILED_COMPONENT_BYTES : MAX_DELIVERABLE_READ_BYTES);
    if (!valid) return this.finish(requestId, err(CORRUPTED));

    pending.state ??= { total: total as number, bytes: bytes as number, parts: new Map() };
    const state = pending.state;
    if (state.total !== total || state.bytes !== bytes)
      return this.finish(requestId, err(CORRUPTED));
    // Doublon : le premier morceau reçu est gardé.
    if (!state.parts.has(seq as number)) {
      state.parts.set(seq as number, data);
      pending.onProgress?.(state.parts.size / state.total);
    }
    if (state.parts.size < state.total) return this.armTimer(requestId);
    const content = new Uint8Array(state.bytes);
    let offset = 0;
    for (let i = 0; i < state.total; i += 1) {
      const part = state.parts.get(i);
      if (!part || offset + part.length > state.bytes)
        return this.finish(requestId, err(CORRUPTED));
      content.set(part, offset);
      offset += part.length;
    }
    // Le total des morceaux doit être exactement la taille annoncée.
    this.finish(requestId, offset === state.bytes ? ok(content) : err(CORRUPTED));
  }
}
