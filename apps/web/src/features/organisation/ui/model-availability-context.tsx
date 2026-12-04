"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { ModelAvailability } from "../domain/model-choice";

/**
 * Modèles accessibles au compte, tels que les sélecteurs de modèle les lisent (#125). Sans fournisseur
 * (ou bridge non relié), la vérification est « inconnue » : rien n'est grisé et rien n'est envoyé. La
 * composition (`src/app`) raccorde le canal du bridge : ce contexte n'importe pas `bridge-connection`.
 */
export interface ModelAvailabilityContextValue {
  readonly availability: ModelAvailability;
  /** L'ordinateur est relié : sinon, pas de demande. */
  readonly linked: boolean;
  /** Demande une vérification (`false` : rien n'est parti). Identité stable : sert de dépendance d'effet. */
  readonly check: () => boolean;
}

const NO_MODEL_AVAILABILITY: ModelAvailabilityContextValue = {
  availability: { status: "unknown" },
  linked: false,
  check: () => false,
};

const ModelAvailabilityContext =
  createContext<ModelAvailabilityContextValue>(NO_MODEL_AVAILABILITY);

export function ModelAvailabilityProvider({
  value,
  children,
}: {
  value: ModelAvailabilityContextValue;
  children: ReactNode;
}) {
  return <ModelAvailabilityContext value={value}>{children}</ModelAvailabilityContext>;
}

/**
 * Les modèles accessibles, pour un sélecteur qui vient de s'ouvrir : demande une vérification au
 * montage, et de nouveau si l'ordinateur se relie. La réponse ne change ni `check` ni `linked` : pas
 * de boucle d'envoi.
 */
export function useModelAvailability(): ModelAvailability {
  const { availability, linked, check } = useContext(ModelAvailabilityContext);
  useEffect(() => {
    if (linked) check();
  }, [linked, check]);
  return availability;
}
