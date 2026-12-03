"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { OrganisationApiFailure } from "../application/organisation-api";
import type { CustomProfileDraft } from "../domain/custom-profile";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import type { Result } from "../domain/result";
import { composeCustomCatalogue } from "./compose-custom-catalogue";
import { listFromRead, settleCreation, type CustomListState } from "./custom-profiles-state";

/**
 * Profils créés par l'utilisateur (« Mes agents ») : lus à l'ouverture de la boutique (`retry` relit
 * après un échec) ; `create` enregistre un profil et, si la réponse manque, vérifie par relecture
 * qu'il n'a pas été créé malgré tout.
 */
export function useCustomProfiles() {
  const [api] = useState(composeCustomCatalogue);
  const [list, setList] = useState<CustomListState>({ status: "ready", profiles: [] });
  const [attempt, setAttempt] = useState(0);
  // Première lecture terminée (réussie ou non) : avant, « aucun agent personnel » n'est pas une certitude.
  const [loaded, setLoaded] = useState(false);
  const profiles = useMemo(() => (list.status === "ready" ? list.profiles : []), [list]);

  useEffect(() => {
    let active = true;
    void api.listCatalogue().then((result) => {
      if (!active) return;
      setList(listFromRead(result));
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [api, attempt]);

  const create = useCallback(
    async (
      draft: CustomProfileDraft,
    ): Promise<Result<RecruitmentProfile, OrganisationApiFailure>> => {
      const created = await api.createCustomProfile(draft);
      const reread =
        !created.ok && created.error.kind === "unavailable" ? await api.listCatalogue() : null;
      const outcome = settleCreation(created, draft, profiles, reread);
      setList({ status: "ready", profiles: outcome.profiles });
      return outcome.result;
    },
    [api, profiles],
  );

  const retry = useCallback(() => setAttempt((count) => count + 1), []);

  return { profiles, list, loaded, create, retry };
}
