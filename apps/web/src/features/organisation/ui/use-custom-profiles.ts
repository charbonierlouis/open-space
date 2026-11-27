"use client";

import { useCallback, useEffect, useState } from "react";
import type { OrganisationApiFailure } from "../application/organisation-api";
import type { CustomProfileDraft } from "../domain/custom-profile";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import { err, ok, type Result } from "../domain/result";
import { composeCustomCatalogue } from "./compose-custom-catalogue";

/**
 * Profils créés par l'utilisateur (« Mes agents ») : lus au montage de la boutique ; `create`
 * enregistre un profil dans l'entreprise et l'ajoute à la liste. Une lecture en échec laisse la
 * liste vide (le catalogue intégré reste utilisable).
 */
export function useCustomProfiles() {
  const [api] = useState(composeCustomCatalogue);
  const [profiles, setProfiles] = useState<readonly RecruitmentProfile[]>([]);

  useEffect(() => {
    let active = true;
    void api.listCatalogue().then((result) => {
      if (active && result.ok) setProfiles(result.value.filter((profile) => profile.createdByUser));
    });
    return () => {
      active = false;
    };
  }, [api]);

  const create = useCallback(
    async (
      draft: CustomProfileDraft,
    ): Promise<Result<RecruitmentProfile, OrganisationApiFailure>> => {
      const created = await api.createCustomProfile(draft);
      if (!created.ok) return err(created.error);
      setProfiles((current) => [...current, created.value]);
      return ok(created.value);
    },
    [api],
  );

  return { profiles, create };
}
