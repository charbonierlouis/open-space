import type {
  HireAgentRequest,
  OrganisationApi,
  OrganisationApiFailure,
} from "@/features/organisation/application/organisation-api";
import type { Agent } from "@/features/organisation/domain/agent";
import type { FloorSlot } from "@/features/organisation/domain/floor-slot";
import type { Office } from "@/features/organisation/domain/office";
import { err, ok, type Result } from "@/features/organisation/domain/result";

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

type Reply<T> = Result<T, OrganisationApiFailure>;

/**
 * Faux du port `OrganisationApi` dont **chaque appel reste en attente** jusqu'à ce que le test le
 * résolve : permet de rejouer les courses entre chargements et créations (réponses dans le
 * désordre). Les appels sont numérotés dans l'ordre où ils sont faits.
 */
export class ControllableOrganisationApi implements OrganisationApi {
  private readonly officeReads: Deferred<Reply<readonly Office[]>>[] = [];
  private readonly agentReads: Deferred<Reply<readonly Agent[]>>[] = [];
  private readonly creations: Deferred<Reply<Office>>[] = [];
  private readonly hirings: Deferred<Reply<Agent>>[] = [];
  /** Demandes de recrutement reçues, dans l'ordre. */
  readonly hireRequests: HireAgentRequest[] = [];

  /** Nombre de chargements démarrés (un chargement = une lecture des bureaux + une des agents). */
  get loadCount(): number {
    return this.officeReads.length;
  }

  get creationCount(): number {
    return this.creations.length;
  }

  get hireCount(): number {
    return this.hirings.length;
  }

  listOffices(): Promise<Reply<readonly Office[]>> {
    const call = deferred<Reply<readonly Office[]>>();
    this.officeReads.push(call);
    return call.promise;
  }

  listAgents(): Promise<Reply<readonly Agent[]>> {
    const call = deferred<Reply<readonly Agent[]>>();
    this.agentReads.push(call);
    return call.promise;
  }

  /** Non utilisé par les courses de la session (emplacements libres déduits de l'état). */
  listFreeSlots(): Promise<Reply<readonly FloorSlot[]>> {
    throw new Error("listFreeSlots n'est pas utilisé par ce faux (non utilisé).");
  }

  createOffice(): Promise<Reply<Office>> {
    const call = deferred<Reply<Office>>();
    this.creations.push(call);
    return call.promise;
  }

  /** Non utilisés par les courses de la session (modification et fermeture : non utilisé). */
  updateOffice(): Promise<Reply<Office>> {
    throw new Error("updateOffice n'est pas utilisé par ce faux (non utilisé).");
  }

  closeOffice(): Promise<Reply<void>> {
    throw new Error("closeOffice n'est pas utilisé par ce faux (non utilisé).");
  }

  hireAgent(request: HireAgentRequest): Promise<Reply<Agent>> {
    this.hireRequests.push(request);
    const call = deferred<Reply<Agent>>();
    this.hirings.push(call);
    return call.promise;
  }

  settleHire(index: number, agent: Agent): void {
    this.hirings[index]!.resolve(ok(agent));
  }

  failHire(index: number, failure: OrganisationApiFailure): void {
    this.hirings[index]!.resolve(err(failure));
  }

  /** Fait rejeter la promesse du recrutement n° `index` (adapter défaillant, hors contrat). */
  rejectHire(index: number, error: unknown): void {
    this.hirings[index]!.reject(error);
  }

  /** Termine le chargement n° `index` avec ces données. */
  settleLoad(index: number, offices: readonly Office[], agents: readonly Agent[] = []): void {
    this.officeReads[index]!.resolve(ok(offices));
    this.agentReads[index]!.resolve(ok(agents));
  }

  /** Fait échouer le chargement n° `index` (API indisponible). */
  failLoad(index: number): void {
    this.officeReads[index]!.resolve(err({ kind: "unavailable" }));
    this.agentReads[index]!.resolve(err({ kind: "unavailable" }));
  }

  settleCreation(index: number, office: Office): void {
    this.creations[index]!.resolve(ok(office));
  }

  failCreation(index: number, failure: OrganisationApiFailure): void {
    this.creations[index]!.resolve(err(failure));
  }
}
