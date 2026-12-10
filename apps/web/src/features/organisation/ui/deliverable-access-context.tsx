"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { DeliverableAccessError } from "../application/deliverable-access";
import type { DeliverableFile, DeliverableRef } from "../application/read-deliverable";
import { err, type Result } from "../domain/result";

/**
 * Accès aux fichiers de l'ordinateur, tel que l'aperçu des livrables le lit (#124). Sans fournisseur,
 * l'ordinateur est « non relié ». La composition (`src/app`) raccorde le canal du bridge : ce contexte
 * n'importe pas `bridge-connection`.
 */
export interface DeliverableAccessValue {
  /** L'ordinateur est relié : sinon le contenu n'est pas lisible (les fiches le restent). */
  readonly linked: boolean;
  read: (
    deliverable: DeliverableRef,
    options?: {
      readonly onProgress?: (fraction: number) => void;
      readonly onCompiling?: () => void;
    },
  ) => Promise<Result<DeliverableFile, DeliverableAccessError>>;
  reveal: (deliverable: DeliverableRef) => Promise<Result<void, DeliverableAccessError>>;
}

const NOT_LINKED: DeliverableAccessValue = {
  linked: false,
  read: () => Promise.resolve(err({ reason: "not_linked" })),
  reveal: () => Promise.resolve(err({ reason: "not_linked" })),
};

const DeliverableAccessContext = createContext<DeliverableAccessValue>(NOT_LINKED);

export function DeliverableAccessProvider({
  value,
  children,
}: {
  value: DeliverableAccessValue;
  children: ReactNode;
}) {
  return <DeliverableAccessContext value={value}>{children}</DeliverableAccessContext>;
}

export const useDeliverableAccess = (): DeliverableAccessValue =>
  useContext(DeliverableAccessContext);
