import type { Id } from "@open-space/shared/domain";
import type { PendingPermissionDesk } from "./pending-permission-desk";

/** Réponse de l'utilisateur à une demande de permission. */
export class RespondToPermission {
  constructor(private readonly desk: PendingPermissionDesk) {}

  /**
   * `false` si la demande est inconnue ou déjà résolue (y compris par la fin de la tâche) : la
   * première réponse l'emporte. `message` : raison du refus transmise à l'agent.
   */
  execute(requestId: Id, allow: boolean, message?: string): boolean {
    const pending = this.desk.get(requestId);
    if (!pending) return false;
    pending.settle(allow ? "allowed" : "denied", message);
    return true;
  }
}
