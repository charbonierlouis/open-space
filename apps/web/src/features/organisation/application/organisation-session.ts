import type { Id } from "@open-space/shared/domain";
import type { Office, OfficeDraft } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import type { Roster } from "../domain/roster";
import type { LoadOrganisation, OrganisationSnapshot } from "./load-organisation";
import type { OpenOfficeFailure, OpenOfficeFromBrowser } from "./open-office-from-browser";

export type OrganisationStatus = "loading" | "ready" | "unavailable";

/** État observable de l'Organisation côté navigateur (immuable : un nouvel objet à chaque changement). */
export interface OrganisationState {
  readonly status: OrganisationStatus;
  /** Dans l'ordre de création ; vide tant que `status !== "ready"`. */
  readonly offices: readonly Office[];
  readonly agentsByOffice: Roster;
  /** Bureau ciblé ; `null` = vue d'ensemble de l'étage. */
  readonly focusedOfficeId: Id | null;
}

export const INITIAL_ORGANISATION_STATE: OrganisationState = {
  status: "loading",
  offices: [],
  agentsByOffice: {},
  focusedOfficeId: null,
};

/** Bureau ciblé, ou `null` en vue d'ensemble. */
export function selectFocusedOffice(state: OrganisationState): Office | null {
  return state.offices.find((office) => office.id === state.focusedOfficeId) ?? null;
}

/**
 * Session de l'Organisation côté navigateur : détient l'état (statut, bureaux, agents, bureau ciblé)
 * et orchestre les cas d'usage. `subscribe` / `getState` suivent le contrat d'un store externe
 * (`getState` renvoie la même référence tant que rien ne change).
 */
export class OrganisationSession {
  private state = INITIAL_ORGANISATION_STATE;
  private readonly listeners = new Set<() => void>();
  /** Numéro du dernier chargement démarré : la réponse d'un chargement plus ancien est ignorée. */
  private generation = 0;

  constructor(
    private readonly loadOrganisation: LoadOrganisation,
    private readonly openOfficeFromBrowser: OpenOfficeFromBrowser,
  ) {}

  getState(): OrganisationState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * (Re)charge les bureaux et les agents. Passe par « chargement » (depuis « prêt », les données
   * précédentes restent visibles) ; un échec donne « indisponible », sans bureau. Un chargement
   * plus récent supplante celui-ci : sa réponse, arrivée trop tard, est ignorée.
   */
  async load(): Promise<void> {
    const generation = ++this.generation;
    this.set({ ...this.state, status: "loading" });
    const loaded = await this.loadOrganisation.execute();
    if (generation !== this.generation) return;
    if (!loaded.ok) {
      this.set({ ...INITIAL_ORGANISATION_STATE, status: "unavailable" });
      return;
    }
    this.apply(loaded.value);
  }

  /**
   * Relit les données sans repasser par « chargement » (l'interface ne bouge pas) ; en cas d'échec
   * ou si un autre chargement a pris le relais, l'état est laissé tel quel.
   */
  private async reconcile(): Promise<void> {
    const generation = ++this.generation;
    const loaded = await this.loadOrganisation.execute();
    if (generation !== this.generation || !loaded.ok) return;
    this.apply(loaded.value);
  }

  private apply({ offices, agentsByOffice }: OrganisationSnapshot): void {
    const kept = offices.some((office) => office.id === this.state.focusedOfficeId);
    this.set({
      status: "ready",
      offices,
      agentsByOffice,
      focusedOfficeId: kept ? this.state.focusedOfficeId : null,
    });
  }

  /** Cible un bureau ; un identifiant inconnu est ignoré. */
  focusOffice(id: Id): void {
    if (this.state.focusedOfficeId === id) return;
    if (!this.state.offices.some((office) => office.id === id)) return;
    this.set({ ...this.state, focusedOfficeId: id });
  }

  /** Revient à la vue d'ensemble. */
  showFloor(): void {
    if (this.state.focusedOfficeId === null) return;
    this.set({ ...this.state, focusedOfficeId: null });
  }

  /**
   * Ouvre un bureau ; en cas de succès il rejoint l'état sans rechargement (sans agent, vue
   * inchangée) — seulement si les données sont « prêtes » et qu'il n'y est pas déjà. Créé pendant un
   * chargement, il est récupéré par un nouveau chargement (celui en cours a pu partir avant) ; si
   * les données sont devenues indisponibles, « Réessayer » le fera apparaître. Hors état « prêt »,
   * l'ouverture est refusée sans appel (`not_ready`, distinct d'« indisponible » : rien n'a pu être
   * créé, la liste n'est pas relue). Une création
   * « indisponible » (délai, réponse perdue) a pu aboutir côté serveur : la liste est relue.
   */
  async openOffice(draft: OfficeDraft): Promise<Result<Office, OpenOfficeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "not_ready" });
    const opened = await this.openOfficeFromBrowser.execute(draft);
    if (!opened.ok) {
      if (opened.error.kind === "unavailable" && this.getState().status === "ready") {
        await this.reconcile();
      }
      return opened;
    }
    const office = opened.value;
    // Relu : l'état a pu changer pendant l'attente de l'API.
    const current = this.getState();
    if (current.status === "loading") {
      void this.load();
    } else if (
      current.status === "ready" &&
      !current.offices.some((known) => known.id === office.id)
    ) {
      this.set({
        ...current,
        offices: [...current.offices, office],
        agentsByOffice: { ...current.agentsByOffice, [office.id]: [] },
      });
    }
    return ok(office);
  }

  private set(next: OrganisationState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
