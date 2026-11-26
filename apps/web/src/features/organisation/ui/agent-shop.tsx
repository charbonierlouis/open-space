"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { findRecruitmentProfile } from "../domain/recruitment-catalogue";
import { HireStep } from "./hire-step";
import { useOrganisation } from "./organisation-provider";
import { agencyAvailability } from "./recruitment-view";
import { ShopCatalogue } from "./shop-catalogue";

/**
 * Contenu de la fenêtre « Boutique d'agents » : catalogue puis étape « Où va travailler X ? ».
 * Désactivé avec un message tant que les bureaux ne sont pas chargés (base arrêtée : pas d'embauche
 * possible, sans erreur bloquante).
 */
export function AgentShop({
  onBuild,
  onHired,
}: {
  onBuild: () => void;
  onHired: (agent: Agent, officeId: Id) => void;
}) {
  const { status, reload } = useOrganisation();
  const uid = useId();
  const [hiring, setHiring] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const availability = agencyAvailability(status);
  const profile = hiring === null ? undefined : findRecruitmentProfile(hiring);
  const buttonId = (profileId: string) => `${uid}-hire-${profileId}`;

  if (!availability.enabled) {
    return (
      <div role="status" className="flex flex-col items-start gap-2 text-sm text-amber-800">
        <p>{availability.message}</p>
        {status === "unavailable" && (
          <button
            type="button"
            onClick={reload}
            className="min-h-11 rounded-xl border border-[#D4D4DE] px-4 py-2 text-sm font-bold text-[#1C1B22] hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5]"
          >
            Réessayer
          </button>
        )}
      </div>
    );
  }

  return (
    <div ref={root}>
      {profile ? (
        <HireStep
          key={profile.id}
          profile={profile}
          onBack={() => {
            flushSync(() => setHiring(null));
            document.getElementById(buttonId(profile.id))?.focus();
          }}
          onBuild={onBuild}
          onHired={onHired}
        />
      ) : (
        <ShopCatalogue
          hireButtonId={buttonId}
          onHire={(profileId) => {
            flushSync(() => setHiring(profileId));
            // Le bouton cliqué disparaît : le focus passe au titre de l'étape.
            root.current?.querySelector<HTMLElement>("h3")?.focus();
          }}
        />
      )}
    </div>
  );
}
