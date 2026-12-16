import type { Id } from "@open-space/shared/domain";
import type { PendingPermissionDesk } from "./pending-permission-desk";

/** Réponse de l'utilisateur à une demande de permission. */
export class RespondToPermission {
  constructor(private readonly desk: PendingPermissionDesk) {}

  /**
   * `false` si la demande est inconnue ou déjà résolue (y compris par la fin de la tâche) : la
   * première réponse l'emporte. `message` : raison du refus transmise à l'agent. `alwaysAllow`
   * (#207, accord seulement) : relève le droit de la demande pour le reste de la session ; le
   * relèvement a lieu avant la reprise de l'agent, pour que son appel suivant en profite.
   */
  execute(requestId: Id, allow: boolean, message?: string, alwaysAllow = false): boolean {
    const pending = this.desk.get(requestId);
    if (!pending) return false;
    if (allow && alwaysAllow) pending.raise?.();
    pending.settle(allow ? "allowed" : "denied", message);
    return true;
  }
}
