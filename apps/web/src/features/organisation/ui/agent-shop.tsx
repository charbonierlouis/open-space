"use client";

import { useId, useState } from "react";
import { flushSync } from "react-dom";
import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { findRecruitmentProfile } from "../domain/recruitment-catalogue";
import { CustomAgentDialog } from "./custom-agent-dialog";
import { HireStep } from "./hire-step";
import { useOrganisation } from "./organisation-provider";
import { agencyAvailability, shopScreen } from "./recruitment-view";
import { ShopCatalogue } from "./shop-catalogue";
import { useCustomProfiles } from "./use-custom-profiles";
import type { ShopFilter } from "./shop-view";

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
  const { status, reload, hiring } = useOrganisation();
  const uid = useId();
  const [step, setStep] = useState<string | null>(null);
  const [filter, setFilter] = useState<ShopFilter>("all");
  const [creating, setCreating] = useState(false);
  const custom = useCustomProfiles();
  // L'étape porte un message d'échec : elle reste montée même si la base devient indisponible.
  const [hireError, setHireError] = useState(false);
  const availability = agencyAvailability(status);
  const profile =
    step === null
      ? undefined
      : (findRecruitmentProfile(step) ??
        custom.profiles.find((candidate) => candidate.id === step));
  const createButtonId = `${uid}-create`;
  const buttonId = (profileId: string) => `${uid}-hire-${profileId}`;
  const titleId = `${uid}-hire-title`;

  // Une embauche est en cours (ou a échoué) : l'étape reste montée (elle porte le résultat) même si la
  // base devient indisponible entre-temps.
  if (shopScreen(availability, { hiring, hireError }) === "unavailable") {
    return (
      <div className="flex flex-col items-start gap-2 text-sm text-amber-800">
        <p role="status">{availability.message}</p>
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
    <div>
      {profile ? (
        <HireStep
          key={profile.id}
          profile={profile}
          titleId={titleId}
          onBack={() => {
            flushSync(() => {
              setStep(null);
              setHireError(false);
            });
            document.getElementById(buttonId(profile.id))?.focus();
          }}
          onBuild={onBuild}
          onHired={onHired}
          onErrorChange={setHireError}
        />
      ) : (
        <ShopCatalogue
          filter={filter}
          onFilterChange={setFilter}
          hireButtonId={buttonId}
          customProfiles={custom.profiles}
          customError={custom.list.status === "error" ? custom.list : null}
          onRetryCustom={custom.retry}
          createButtonId={createButtonId}
          onCreate={() => setCreating(true)}
          onHire={(profileId) => {
            flushSync(() => setStep(profileId));
            // Le bouton cliqué disparaît : le focus passe au titre de l'étape.
            document.getElementById(titleId)?.focus();
          }}
        />
      )}
      {creating && (
        <CustomAgentDialog
          onCreate={async (draft) => {
            const created = await custom.create(draft);
            if (created.ok) {
              // L'agent apparaît dans « Mes agents » : on y va, et le focus revient à la tuile.
              flushSync(() => {
                setFilter("mine");
                setCreating(false);
              });
              document.getElementById(buttonId(created.value.id))?.focus();
            }
            return created;
          }}
          onClose={() => {
            flushSync(() => setCreating(false));
            document.getElementById(createButtonId)?.focus();
          }}
        />
      )}
    </div>
  );
}
