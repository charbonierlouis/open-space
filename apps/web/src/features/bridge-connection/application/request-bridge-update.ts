import { canRequestUpdate } from "../domain/connection-state";
import { isUpdateInFlight } from "../domain/bridge-update";
import type { BridgeUpdatePort, NewRequestId } from "./ports";

/** Confirmation à demander : des agents travaillent et seraient interrompus. */
export interface UpdateConfirmation {
  readonly runningAgents: number;
}

/**
 * Cas d'usage : mettre à jour l'assistant depuis le site (#155). La demande part sans `force` ; si
 * des agents travaillent, l'assistant répond « busy » et ne fait rien : l'utilisateur confirme alors
 * (`confirm`), et la demande repart avec `force`. La progression (téléchargement, redémarrage) est
 * lue dans l'état de la connexion, qui se reconnecte seule après l'installation.
 */
export class RequestBridgeUpdate {
  constructor(
    private readonly port: BridgeUpdatePort,
    private readonly newId: NewRequestId,
  ) {}

  /** Demande la mise à jour ; `false` si elle n'est pas permise ou déjà en cours. */
  execute(): boolean {
    const { state } = this.port;
    if (!canRequestUpdate(state) || isUpdateInFlight(state.update)) return false;
    return this.port.requestUpdate(this.newId(), false);
  }

  /** Confirmation attendue de l'utilisateur, `null` s'il n'y en a pas. */
  confirmation(): UpdateConfirmation | null {
    const { update } = this.port.state;
    return update.phase === "busy" ? { runningAgents: update.runningAgents } : null;
  }

  /** L'utilisateur accepte d'interrompre les agents : renvoie la demande avec `force`. */
  confirm(): boolean {
    if (this.confirmation() === null || !canRequestUpdate(this.port.state)) return false;
    return this.port.requestUpdate(this.newId(), true);
  }
}
