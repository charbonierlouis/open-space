import type { DeliverableAccessFailureReason, WorkspaceEvent } from "../domain/workspace/events";
import type { FileRevealer } from "./ports/file-revealer";
import type { Logger } from "./ports/logger";
import type { WorkspaceFileSystem } from "./ports/workspace-file-system";
import { resolveDeliverableTarget, type DeliverableRequest } from "./resolve-deliverable-target";

export interface RevealDeliverableDeps {
  fs: WorkspaceFileSystem;
  /** Racine autorisée des dossiers de travail (déjà résolue). */
  workspaceRoot: string;
  revealer: FileRevealer;
  logger: Logger;
}

/**
 * « Voir dans le dossier » (`deliverable.reveal`) : mêmes validations que la lecture (sans la borne de
 * taille), puis ouverture de l'explorateur sur le chemin réel. Au plus une ouverture en cours par
 * connexion : les demandes suivantes reçoivent tout de suite `superseded`. Réponse à l'émetteur seul ;
 * ni chemin ni dossier dans les journaux.
 */
export class RevealDeliverable {
  /** Connexions dont une ouverture est en cours (valeur : l'ouverture a-t-elle été abandonnée ?). */
  private readonly inFlight = new Map<string, { cancelled: boolean }>();

  constructor(private readonly deps: RevealDeliverableDeps) {}

  execute(
    connectionId: string,
    request: DeliverableRequest,
    send: (event: WorkspaceEvent) => void,
  ): void {
    const { requestId } = request;
    const fail = (reason: DeliverableAccessFailureReason) => {
      this.deps.logger.info(`deliverable.reveal ${requestId} refusée : ${reason}`);
      send({ kind: "DeliverableAccessFailed", requestId, reason });
    };
    if (this.inFlight.has(connectionId)) return fail("superseded");
    const target = resolveDeliverableTarget(this.deps.fs, this.deps.workspaceRoot, request);
    if (!target.ok) return fail(target.reason);

    const state = { cancelled: false };
    this.inFlight.set(connectionId, state);
    void this.deps.revealer
      .reveal(target.real)
      .catch(() => "unavailable" as const)
      .then((outcome) => {
        if (this.inFlight.get(connectionId) === state) this.inFlight.delete(connectionId);
        if (state.cancelled) return;
        if (outcome === "revealed") {
          this.deps.logger.info(`deliverable.reveal ${requestId} : ouvert`);
          send({ kind: "DeliverableRevealed", requestId });
        } else {
          fail("reveal_unavailable");
        }
      });
  }

  /** Connexion fermée : la réponse de l'ouverture en cours est abandonnée. */
  release(connectionId: string): void {
    const state = this.inFlight.get(connectionId);
    if (state) state.cancelled = true;
    this.inFlight.delete(connectionId);
  }
}
