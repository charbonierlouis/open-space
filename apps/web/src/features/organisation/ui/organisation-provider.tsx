"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Id } from "@open-space/shared/domain";
import {
  INITIAL_ORGANISATION_STATE,
  selectFocusedOffice,
  type OrganisationSession,
  type OrganisationState,
} from "../application/organisation-session";
import type { Agent } from "../domain/agent";
import type { Office, OfficeChanges, OfficeDraft } from "../domain/office";
import type { Result } from "../domain/result";
import type { AgentRevisionRequest } from "../application/organisation-api";
import type { AgentChangeFailure } from "../application/revise-agent-from-browser";
import type { HireFromCatalogueFailure } from "../application/hire-from-catalogue";
import type { ChangeOfficeFailure } from "../application/change-office-from-browser";
import type { OpenOfficeFailure } from "../application/open-office-from-browser";
import { composeOrganisationSession } from "./compose-organisation-session";

/**
 * Interface de l'état de l'Organisation pour l'UI et la scène 3D.
 *
 * - `status` : `loading` | `ready` | `unavailable` (API ou base indisponible : afficher le bureau
 *   par défaut ; `offices` est alors vide).
 * - `offices` : bureaux dans l'ordre de création ; `agentsByOffice[office.id]` : ses agents.
 * - `focusedOfficeId` / `focusedOffice` : bureau ciblé, `null` = vue d'ensemble de l'étage.
 * - `focusOffice(id)` (clic sur un bureau de la scène ou de la liste), `showFloor()`,
 *   `openOffice(draft)` (le bureau créé rejoint `offices` sans rechargement), `reload()`.
 * - `updateOffice(id, changes)` (renommer, changer d'ambiance) et `closeOffice(id)` (bureau vide) :
 *   l'état est mis à jour sans rechargement.
 * - `hireAgent(profileId, officeId)` : recrute un profil du catalogue ; l'agent rejoint
 *   `agentsByOffice[officeId]` sans rechargement.
 * - `updateAgent(id, revision)` (fiche : prénom, métier, couleur, façon de travailler, consignes, et
 *   bureau) et `dismissAgent(id)` (renvoi) : l'état est mis à jour sans rechargement.
 */
export interface UseOrganisation extends OrganisationState {
  readonly focusedOffice: Office | null;
  focusOffice: (id: Id) => void;
  showFloor: () => void;
  openOffice: (draft: OfficeDraft) => Promise<Result<Office, OpenOfficeFailure>>;
  updateOffice: (id: Id, changes: OfficeChanges) => Promise<Result<Office, ChangeOfficeFailure>>;
  closeOffice: (id: Id) => Promise<Result<void, ChangeOfficeFailure>>;
  hireAgent: (profileId: string, officeId: Id) => Promise<Result<Agent, HireFromCatalogueFailure>>;
  updateAgent: (
    id: Id,
    revision: AgentRevisionRequest,
  ) => Promise<Result<Agent, AgentChangeFailure>>;
  dismissAgent: (id: Id) => Promise<Result<void, AgentChangeFailure>>;
  reload: () => void;
}

const SessionContext = createContext<OrganisationSession | null>(null);

/** Adapter React : compose la session, charge les données au montage et la partage à ses enfants. */
export function OrganisationProvider({ children }: { children: ReactNode }) {
  const [session] = useState(composeOrganisationSession);

  useEffect(() => {
    void session.load();
  }, [session]);

  return <SessionContext value={session}>{children}</SessionContext>;
}

export function useOrganisation(): UseOrganisation {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useOrganisation doit être utilisé sous <OrganisationProvider>.");

  // Stable tant que la session l'est : sinon `useSyncExternalStore` se réabonnerait à chaque rendu.
  const subscribe = useCallback((listener: () => void) => session.subscribe(listener), [session]);
  const state = useSyncExternalStore(
    subscribe,
    () => session.getState(),
    () => INITIAL_ORGANISATION_STATE,
  );
  const focusOffice = useCallback((id: Id) => session.focusOffice(id), [session]);
  const showFloor = useCallback(() => session.showFloor(), [session]);
  const openOffice = useCallback((draft: OfficeDraft) => session.openOffice(draft), [session]);
  const updateOffice = useCallback(
    (id: Id, changes: OfficeChanges) => session.updateOffice(id, changes),
    [session],
  );
  const closeOffice = useCallback((id: Id) => session.closeOffice(id), [session]);
  const hireAgent = useCallback(
    (profileId: string, officeId: Id) => session.hireAgent(profileId, officeId),
    [session],
  );
  const updateAgent = useCallback(
    (id: Id, revision: AgentRevisionRequest) => session.updateAgent(id, revision),
    [session],
  );
  const dismissAgent = useCallback((id: Id) => session.dismissAgent(id), [session]);
  const reload = useCallback(() => void session.load(), [session]);

  return useMemo(
    () => ({
      ...state,
      focusedOffice: selectFocusedOffice(state),
      focusOffice,
      showFloor,
      openOffice,
      updateOffice,
      closeOffice,
      hireAgent,
      updateAgent,
      dismissAgent,
      reload,
    }),
    [
      state,
      focusOffice,
      showFloor,
      openOffice,
      updateOffice,
      closeOffice,
      hireAgent,
      updateAgent,
      dismissAgent,
      reload,
    ],
  );
}

/**
 * Session de l'Organisation, pour la composition (`src/app`) : le travail en direct la recharge
 * après chaque écriture que le serveur fait à la suite d'un événement de l'ordinateur.
 */
export function useOrganisationSession(): OrganisationSession {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error("useOrganisationSession doit être utilisé sous <OrganisationProvider>.");
  }
  return session;
}
