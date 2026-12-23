"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { flushSync } from "react-dom";
import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { RECRUITMENT_CATALOGUE, findRecruitmentProfile } from "../domain/recruitment-catalogue";
import { BUTTON } from "@/shared/ui/button";
import { CustomAgentDialog } from "./custom-agent-dialog";
import { DuplicateStep } from "./duplicate-step";
import { duplicationColor, duplicationOffers } from "./duplicate-step-view";
import { HireStep } from "./hire-step";
import { useOrganisation } from "./organisation-provider";
import { agencyAvailability, shopScreen } from "./recruitment-view";
import { ShopCatalogue } from "./shop-catalogue";
import { useCustomProfiles } from "./use-custom-profiles";
import {
  INITIAL_SHOP_TAB,
  SHOP_TABS,
  hiredProfileIds,
  type ShopFilter,
  type ShopTab,
} from "./shop-view";
import { moveChoice } from "./task-assign-view";
import { WorkflowsWindow } from "./workflows-window";

/**
 * Contenu de la fenêtre « Boutique d'agents » : catalogue puis étape « Où va travailler X ? » ou
 * « Dupliquer X » (#444).
 * Désactivé avec un message tant que les bureaux ne sont pas chargés (base arrêtée : pas d'embauche
 * possible, sans erreur bloquante).
 */
function AgentsTab({
  onBuild,
  onHired,
}: {
  onBuild: () => void;
  onHired: (agent: Agent, officeId: Id) => void;
}) {
  const { status, reload, hiring, agentsByOffice } = useOrganisation();
  const uid = useId();
  const [step, setStep] = useState<string | null>(null);
  // Duplication ouverte (#444) : la source et les tirages sont figés à l'ouverture.
  const [duplication, setDuplication] = useState<{
    profileId: string;
    source: Agent;
    color: string;
    draw: number;
  } | null>(null);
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
  const duplicateButtonId = (profileId: string) => `${uid}-duplicate-${profileId}`;
  const agents = Object.values(agentsByOffice).flat();
  const duplications = duplicationOffers(agents);

  const openDuplication = (profileId: string) => {
    const sourceId = duplications.get(profileId)?.sourceId;
    const source = agents.find((agent) => agent.id === sourceId);
    if (!source) return;
    const color = duplicationColor(source, agents);
    flushSync(() => setDuplication({ profileId, source, color, draw: Math.random() }));
    document.getElementById(titleId)?.focus();
  };

  // Une embauche est en cours (ou a échoué) : l'étape reste montée (elle porte le résultat) même si la
  // base devient indisponible entre-temps.
  if (shopScreen(availability, { hiring, hireError }) === "unavailable") {
    return (
      <div className="flex flex-col items-start gap-2 text-sm text-warning">
        <p role="status">{availability.message}</p>
        {status === "unavailable" && (
          <button type="button" onClick={reload} className={BUTTON.secondary}>
            Réessayer
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      {duplication ? (
        <DuplicateStep
          key={duplication.source.id}
          opened={duplication}
          pronoun={
            [...RECRUITMENT_CATALOGUE, ...custom.profiles].find(
              (candidate) => candidate.id === duplication.profileId,
            )?.pronoun ?? "neutre"
          }
          profiles={custom.profiles}
          profilesLoaded={custom.loaded}
          titleId={titleId}
          onBack={() => {
            flushSync(() => {
              setDuplication(null);
              setHireError(false);
            });
            // La source a pu être renvoyée : la carte redevient alors embauchable.
            (
              document.getElementById(duplicateButtonId(duplication.profileId)) ??
              document.getElementById(buttonId(duplication.profileId))
            )?.focus();
          }}
          onBuild={onBuild}
          onHired={onHired}
          onErrorChange={setHireError}
        />
      ) : profile ? (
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
          hiredIds={hiredProfileIds(agents)}
          duplications={duplications}
          duplicateButtonId={duplicateButtonId}
          onDuplicate={openDuplication}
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

/**
 * Contenu de la fenêtre « Boutique » (#75) : l'onglet « Agents » (catalogue et embauche) et l'onglet
 * « Workflows » (par défaut et les miens, avec leur mini-schéma). Les flèches, Début et Fin passent d'un
 * onglet à l'autre ; l'onglet des agents reste monté (une embauche en cours n'est pas perdue).
 */
export function AgentShop(props: {
  onBuild: () => void;
  onHired: (agent: Agent, officeId: Id) => void;
}) {
  const uid = useId();
  const [tab, setTab] = useState<ShopTab>(INITIAL_SHOP_TAB);
  // L'onglet des workflows se monte à la première visite puis reste monté (saisie et fenêtres conservées).
  const [visitedWorkflows, setVisitedWorkflows] = useState(false);
  const show = (next: ShopTab) => {
    if (next === "workflows") setVisitedWorkflows(true);
    setTab(next);
  };
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = SHOP_TABS.findIndex((candidate) => candidate.id === tab);
    const next = moveChoice({ index, count: SHOP_TABS.length, key: event.key });
    if (next === null || event.key === "ArrowDown" || event.key === "ArrowUp") return;
    event.preventDefault();
    show(SHOP_TABS[next]!.id);
    refs.current[next]?.focus();
  };
  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label="Boutique"
        onKeyDown={onKeyDown}
        className="flex gap-2 overflow-x-auto"
      >
        {SHOP_TABS.map((candidate, index) => {
          const selected = candidate.id === tab;
          return (
            <button
              key={candidate.id}
              ref={(element) => {
                refs.current[index] = element;
              }}
              type="button"
              role="tab"
              id={`${uid}-tab-${candidate.id}`}
              aria-selected={selected}
              aria-controls={`${uid}-panel-${candidate.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => show(candidate.id)}
              className={`min-h-11 shrink-0 rounded-full px-5 text-sm font-bold whitespace-nowrap ${FOCUS_RING} ${
                selected ? "bg-accent text-on-accent" : "bg-surface2 text-ink"
              }`}
            >
              {candidate.label}
            </button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`${uid}-panel-agents`}
        aria-labelledby={`${uid}-tab-agents`}
        hidden={tab !== "agents"}
      >
        <AgentsTab {...props} />
      </div>
      {visitedWorkflows && (
        <div
          role="tabpanel"
          id={`${uid}-panel-workflows`}
          aria-labelledby={`${uid}-tab-workflows`}
          hidden={tab !== "workflows"}
        >
          <WorkflowsWindow />
        </div>
      )}
    </div>
  );
}
