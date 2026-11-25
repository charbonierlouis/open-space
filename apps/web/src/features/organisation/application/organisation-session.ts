import type { Id } from "@open-space/shared/domain";
import type { Office, OfficeDraft } from "../domain/office";
import { err, ok, type Result } from "../domain/result";
import type { Roster } from "../domain/roster";
import type { LoadOrganisation } from "./load-organisation";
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

  /** (Re)charge les bureaux et les agents ; un échec donne le statut « indisponible ». */
  async load(): Promise<void> {
    this.set({ ...this.state, status: "loading" });
    const loaded = await this.loadOrganisation.execute();
    if (!loaded.ok) {
      this.set({ ...INITIAL_ORGANISATION_STATE, status: "unavailable" });
      return;
    }
    const { offices, agentsByOffice } = loaded.value;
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

  /** Ouvre un bureau ; en cas de succès il rejoint l'état sans rechargement (sans agent, vue inchangée). */
  async openOffice(draft: OfficeDraft): Promise<Result<Office, OpenOfficeFailure>> {
    if (this.state.status !== "ready") return err({ kind: "unavailable" });
    const opened = await this.openOfficeFromBrowser.execute(draft);
    if (!opened.ok) return opened;
    const office = opened.value;
    this.set({
      ...this.state,
      offices: [...this.state.offices, office],
      agentsByOffice: { ...this.state.agentsByOffice, [office.id]: [] },
    });
    return ok(office);
  }

  private set(next: OrganisationState): void {
    this.state = next;
    for (const listener of [...this.listeners]) listener();
  }
}
