import {
  DELIVERABLE_CHUNK_DATA_LENGTH,
  MAX_COMPILED_COMPONENT_BYTES,
  MAX_DELIVERABLE_READ_BYTES,
  MAX_REACT_COMPONENT_SOURCE_BYTES,
} from "@open-space/shared/domain";
import {
  type ComponentLanguage,
  containsForbiddenScriptSequence,
  reactComponentLanguage,
  sanitizeCompileMessage,
  sanitizeImportSpecifier,
} from "../domain/workspace/component-compilation";
import type { DeliverableAccessFailed } from "../domain/workspace/events";
import type { ComponentCompiler } from "./ports/component-compiler";
import type { DeliverableTransport } from "./ports/deliverable-transport";
import type { Logger } from "./ports/logger";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveDeliverableTarget, type DeliverableRequest } from "./resolve-deliverable-target";

export type { DeliverableRequest } from "./resolve-deliverable-target";

/** Octets du fichier par morceau : 3 octets donnent 4 caractères base64, donc des morceaux alignés. */
const BYTES_PER_CHUNK = (DELIVERABLE_CHUNK_DATA_LENGTH / 4) * 3;

export interface ReadDeliverableDeps {
  fs: WorkspaceFileSystem;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
  logger: Logger;
  /** Compilation des composants React (#153) ; absent : la lecture `compiled` échoue (`unreadable`). */
  compiler?: ComponentCompiler;
}

/** Lecture en cours d'une connexion. */
interface ActiveRead {
  requestId: string;
  transport: DeliverableTransport;
  cancelled: boolean;
  /** Annule la compilation en cours (lecture remplacée ou connexion fermée). */
  abort: AbortController;
}

/**
 * Lit le contenu d'un livrable pour l'aperçu (`deliverable.read`) : confinement complet, lecture en
 * une fois (au plus `MAX_DELIVERABLE_READ_BYTES`) puis envoi en morceaux base64 qui attendent la
 * contre-pression du transport. En mode `compiled` (#153), un `.jsx` / `.tsx` d'au plus
 * `MAX_REACT_COMPONENT_SOURCE_BYTES` est compilé par le port `ComponentCompiler` et c'est le bundle
 * qui est envoyé, de la même façon. Une seule lecture à la fois par connexion : une nouvelle demande
 * remplace la précédente (`superseded`, compilation comprise) ; la fermeture de la connexion l'annule.
 * Les réponses ne vont qu'à l'émetteur ; rien de ce qui désigne ou compose le fichier (chemin,
 * source, bundle, message du compilateur) n'est journalisé.
 */
export class ReadDeliverable {
  private readonly active = new Map<string, ActiveRead>();

  constructor(private readonly deps: ReadDeliverableDeps) {}

  execute(
    connectionId: string,
    request: DeliverableRequest,
    transport: DeliverableTransport,
  ): void {
    const { requestId } = request;
    this.supersede(connectionId);
    const fail = (event: Omit<DeliverableAccessFailed, "kind" | "requestId">) => {
      this.deps.logger.info(`deliverable.read ${requestId} refusée : ${event.reason}`);
      transport.send({ kind: "DeliverableAccessFailed", requestId, ...event });
    };

    if (request.mode === "invalid") return fail({ reason: "invalid_request" });
    const compiled = request.mode === "compiled";
    const language = reactComponentLanguage(request.path);
    if (compiled && language === null) return fail({ reason: "invalid_request" });

    const target = resolveDeliverableTarget(this.deps.fs, this.deps.workspaceRoot, request);
    if (!target.ok) return fail({ reason: target.reason });
    if (compiled && target.size > MAX_REACT_COMPONENT_SOURCE_BYTES) {
      return fail({ reason: "too_large", bytes: target.size });
    }
    const content = this.deps.fs.readFile(
      target.real,
      compiled ? MAX_REACT_COMPONENT_SOURCE_BYTES : MAX_DELIVERABLE_READ_BYTES,
    );
    if (!content.ok) {
      return fail({
        reason: content.reason,
        ...(content.size === undefined ? {} : { bytes: content.size }),
      });
    }

    const read: ActiveRead = {
      requestId,
      transport,
      cancelled: false,
      abort: new AbortController(),
    };
    this.active.set(connectionId, read);
    if (!compiled || language === null) {
      this.deps.logger.info(`deliverable.read ${requestId} : ${content.bytes.length} octets`);
      void this.stream(connectionId, read, content.bytes);
      return;
    }
    this.deps.logger.info(
      `deliverable.read ${requestId} : compilation (${content.bytes.length} octets)`,
    );
    void this.compile(connectionId, read, content.bytes.toString("utf8"), language);
  }

  /** Connexion fermée : sa lecture en cours est abandonnée, sans rien envoyer. */
  release(connectionId: string): void {
    const read = this.active.get(connectionId);
    if (read) {
      read.cancelled = true;
      read.abort.abort();
    }
    this.active.delete(connectionId);
  }

  private supersede(connectionId: string): void {
    const previous = this.active.get(connectionId);
    if (!previous) return;
    previous.cancelled = true;
    previous.abort.abort();
    this.active.delete(connectionId);
    previous.transport.send({
      kind: "DeliverableAccessFailed",
      requestId: previous.requestId,
      reason: "superseded",
    });
  }

  /** Compile le composant puis, si le bundle est admis, l'envoie comme une lecture brute. */
  private async compile(
    connectionId: string,
    read: ActiveRead,
    source: string,
    language: ComponentLanguage,
  ): Promise<void> {
    const outcome = await this.runCompiler(read, source, language);
    if (read.cancelled) return;
    if (outcome.kind === "failed") {
      this.finish(connectionId, read);
      this.deps.logger.info(`deliverable.read ${read.requestId} refusée : ${outcome.event.reason}`);
      read.transport.send({
        kind: "DeliverableAccessFailed",
        requestId: read.requestId,
        ...outcome.event,
      });
      return;
    }
    this.deps.logger.info(
      `deliverable.read ${read.requestId} : bundle de ${outcome.bundle.length} octets`,
    );
    await this.stream(connectionId, read, outcome.bundle);
  }

  private async runCompiler(
    read: ActiveRead,
    source: string,
    language: ComponentLanguage,
  ): Promise<
    | { kind: "failed"; event: Omit<DeliverableAccessFailed, "kind" | "requestId"> }
    | { kind: "bundle"; bundle: Buffer }
  > {
    const { compiler } = this.deps;
    if (!compiler) return { kind: "failed", event: { reason: "unreadable" } };
    let result;
    try {
      result = await compiler.compile({ source, language, signal: read.abort.signal });
    } catch {
      // Panne interne ou annulation : rien du message (il pourrait citer un chemin) ne sort.
      return { kind: "failed", event: { reason: "unreadable" } };
    }
    if (!result.ok) {
      return {
        kind: "failed",
        event:
          result.reason === "unsupported_import"
            ? { reason: "unsupported_import", module: sanitizeImportSpecifier(result.module) }
            : { reason: "compile_error", message: sanitizeCompileMessage(result.message) },
      };
    }
    const bundle = Buffer.from(result.bundle, "utf8");
    if (bundle.length > MAX_COMPILED_COMPONENT_BYTES) {
      return { kind: "failed", event: { reason: "too_large", bytes: bundle.length } };
    }
    if (containsForbiddenScriptSequence(result.bundle)) {
      return {
        kind: "failed",
        event: {
          reason: "compile_error",
          message: "le code compilé contient une séquence interdite dans une page",
        },
      };
    }
    return { kind: "bundle", bundle };
  }

  private finish(connectionId: string, read: ActiveRead): void {
    if (this.active.get(connectionId) === read) this.active.delete(connectionId);
  }

  private async stream(connectionId: string, read: ActiveRead, bytes: Buffer): Promise<void> {
    const total = Math.max(1, Math.ceil(bytes.length / BYTES_PER_CHUNK));
    try {
      for (let seq = 0; seq < total; seq += 1) {
        await read.transport.drained();
        if (read.cancelled) return;
        const slice = bytes.subarray(seq * BYTES_PER_CHUNK, (seq + 1) * BYTES_PER_CHUNK);
        read.transport.send({
          kind: "DeliverableChunkSent",
          requestId: read.requestId,
          seq,
          total,
          bytes: bytes.length,
          data: slice.toString("base64"),
        });
      }
    } catch {
      // Transport fermé ou en erreur : la lecture est abandonnée.
    } finally {
      this.finish(connectionId, read);
    }
  }
}
