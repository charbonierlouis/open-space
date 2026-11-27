import type { OrganisationApiFailure } from "@/features/organisation/application/organisation-api";
import { ApplyTaskLifecycleEvent } from "@/features/organisation/application/apply-task-lifecycle-event";
import { ClaimTasksForDispatch } from "@/features/organisation/application/claim-tasks-for-dispatch";
import { ReconcileRunningTasks } from "@/features/organisation/application/reconcile-running-tasks";
import type { TaskAssignment } from "@/features/organisation/domain/dispatch";
import type { OrganisationError } from "@/features/organisation/domain/errors";
import { err, ok, type Result } from "@/features/organisation/domain/result";
import type { AliveSession } from "@/features/organisation/domain/task";
import type { TaskLifecycleEvent } from "@/features/organisation/domain/task-lifecycle";
import { FakeOrganisationApi } from "./fake-organisation-api";
import type { OrganisationWorld } from "./organisation-world";

const rejection = (error: OrganisationError): OrganisationApiFailure => ({
  kind: "rejected",
  code: error.code,
  message: error.message,
});

/**
 * Faux de `OrganisationApi` adossé aux **vrais cas d'usage serveur** (réservation, relais,
 * réconciliation) sur le monde en mémoire : permet de tester le navigateur et le serveur ensemble,
 * sans HTTP. `relayFailure` simule une panne du relais **avant** d'écrire (le serveur ne voit rien).
 */
export class ServerBackedOrganisationApi extends FakeOrganisationApi {
  constructor(private readonly world: OrganisationWorld) {
    super();
  }

  override async relayLifecycleEvent(
    event: TaskLifecycleEvent,
  ): Promise<Result<{ readonly outcome: "applied" | "ignored" }, OrganisationApiFailure>> {
    this.relayed.push(event);
    if (this.relayFailure) return err(this.relayFailure);
    const applied = await new ApplyTaskLifecycleEvent(...this.world.deps).execute(event);
    return applied.ok ? ok(applied.value) : err(rejection(applied.error));
  }

  override async claimTasks(
    capacity: number,
  ): Promise<Result<readonly TaskAssignment[], OrganisationApiFailure>> {
    this.claimRequests.push(capacity);
    if (this.claimFailure) return err(this.claimFailure);
    const claimed = await new ClaimTasksForDispatch(...this.world.deps).execute(capacity);
    return claimed.ok ? ok(claimed.value) : err(rejection(claimed.error));
  }

  override async reconcile(
    alive: readonly AliveSession[],
  ): Promise<Result<{ readonly lost: readonly string[] }, OrganisationApiFailure>> {
    this.reconciled.push(alive);
    if (this.reconcileFailure) return err(this.reconcileFailure);
    const result = await new ReconcileRunningTasks(...this.world.deps).execute({ alive });
    return result.ok ? ok(result.value) : err(rejection(result.error));
  }
}
