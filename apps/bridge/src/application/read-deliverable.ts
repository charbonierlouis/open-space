import {
  DELIVERABLE_CHUNK_DATA_LENGTH,
  MAX_DELIVERABLE_READ_BYTES,
} from "@open-space/shared/domain";
import type { DeliverableAccessFailureReason } from "../domain/workspace/events";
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
}

/** Lecture en cours d'une connexion. */
interface ActiveRead {
  requestId: string;
  transport: DeliverableTransport;
  cancelled: boolean;
}

/**
 * Lit le contenu d'un livrable pour l'aperçu (`deliverable.read`) : confinement complet, lecture en
 * une fois (au plus `MAX_DELIVERABLE_READ_BYTES`) puis envoi en morceaux base64 qui attendent la
 * contre-pression du transport. Une seule lecture à la fois par connexion : une nouvelle demande
 * remplace la précédente (`superseded`) ; la fermeture de la connexion l'annule. Les réponses ne vont
 * qu'à l'émetteur ; rien de ce qui désigne ou compose le fichier n'est journalisé.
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
    const fail = (reason: DeliverableAccessFailureReason, bytes?: number) => {
      this.deps.logger.info(`deliverable.read ${requestId} refusée : ${reason}`);
      transport.send({
        kind: "DeliverableAccessFailed",
        requestId,
        reason,
        ...(bytes === undefined ? {} : { bytes }),
      });
    };

    const target = resolveDeliverableTarget(this.deps.fs, this.deps.workspaceRoot, request);
    if (!target.ok) return fail(target.reason);
    const content = this.deps.fs.readFile(target.real, MAX_DELIVERABLE_READ_BYTES);
    if (!content.ok) return fail(content.reason, content.size);

    this.deps.logger.info(`deliverable.read ${requestId} : ${content.bytes.length} octets`);
    const read: ActiveRead = { requestId, transport, cancelled: false };
    this.active.set(connectionId, read);
    void this.stream(connectionId, read, content.bytes);
  }

  /** Connexion fermée : sa lecture en cours est abandonnée, sans rien envoyer. */
  release(connectionId: string): void {
    const read = this.active.get(connectionId);
    if (read) read.cancelled = true;
    this.active.delete(connectionId);
  }

  private supersede(connectionId: string): void {
    const previous = this.active.get(connectionId);
    if (!previous) return;
    previous.cancelled = true;
    this.active.delete(connectionId);
    previous.transport.send({
      kind: "DeliverableAccessFailed",
      requestId: previous.requestId,
      reason: "superseded",
    });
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
      if (this.active.get(connectionId) === read) this.active.delete(connectionId);
    }
  }
}
