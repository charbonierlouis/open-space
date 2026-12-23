"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import type { Id } from "@open-space/shared/domain";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { HandIcon } from "@/shared/ui/icons";
import type { Agent } from "../domain/agent";
import { INHERIT_TOOL_ACCESS, resolveToolIds, type ToolAccess } from "../domain/tool-access";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import { CapabilityList } from "./capability-list";
import {
  hireButtonLabel,
  explicitChoice,
  hireButtonShortLabel,
  hireStepEscape,
  hireStepTitle,
  installsLine,
  permissionReminder,
  preselectedOffice,
  seatChoices,
  seatNotice,
  selectedOffice,
} from "./hire-step-view";
import { accessSaveOutcome, toolsUnavailableNote } from "./company-tools-view";
import { useOrganisation } from "./organisation-provider";
import { ToolAccessField } from "./tool-access-field";
import { submittableAccess } from "./tool-access-view";
import { useCompanyTools } from "./use-company-tools";
import { useModelAvailability } from "./model-availability-context";
import { BackToShop, OfficeSeatCards, StepHeader, STEP_FOOTER, STEP_SUBMIT } from "./step-parts";
import { ModelChoiceGroup } from "./model-choice-group";
import { effectiveModelChoice } from "./model-choice-view";
import type { ModelChoice } from "../domain/model-choice";
import { attemptHire, describeHireFailure } from "./recruitment-view";
import { shopCards } from "./shop-view";

/**
 * Étape « Où va travailler X ? » : bureaux en cartes radio avec pastilles de postes (bureau complet
 * grisé), « Ouvrir un nouveau bureau », rappel de l'accord, puis « Embaucher X dans « Bureau » ». Le
 * recrutement passe par la session (file, relecture) ; un échec reste ici, en `role="alert"`.
 */
export function HireStep({
  profile,
  titleId,
  onBack,
  onBuild,
  onHired,
  onErrorChange,
}: {
  profile: RecruitmentProfile;
  /** Id du titre de l'étape : la boutique y pose le focus à l'aller. */
  titleId: string;
  /** « ← Boutique ». */
  onBack: () => void;
  /** « Ouvrir un nouveau bureau » : ouvre la fenêtre « Construire une pièce ». */
  onBuild: () => void;
  /** L'agent est embauché : la coque ferme la fenêtre, cible le bureau et annonce l'arrivée. */
  onHired: (agent: Agent, officeId: Id) => void;
  /** L'étape porte (ou non) un message d'échec : la boutique la garde montée tant qu'elle en porte un. */
  onErrorChange?: (failed: boolean) => void;
}) {
  const { offices, agentsByOffice, focusedOffice, hireAgent, reload } = useOrganisation();
  const companyTools = useCompanyTools();
  const [toolAccess, setToolAccess] = useState<ToolAccess>(INHERIT_TOOL_ACCESS);
  // Embauché, mais ses outils n'ont pas pu être enregistrés : il garde ceux du bureau jusqu'à correction.
  const [hired, setHired] = useState<{
    agent: Agent;
    officeId: Id;
    access: ToolAccess;
  } | null>(null);
  const [retrying, setRetrying] = useState(false);
  const uid = useId();
  const [picked, setPicked] = useState<Id | null>(null);
  const [pickedModel, setPickedModel] = useState<ModelChoice | null>(null);
  const availability = useModelAvailability();
  // Le modèle conseillé du profil est présélectionné ; il reste modifiable.
  const model = effectiveModelChoice({
    picked: pickedModel,
    recommended: profile.recommendedModel,
    availability,
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const card = shopCards([profile])[0]!;
  const name = profile.draft.name;
  const choices = seatChoices(offices, agentsByOffice);
  // Bureau présélectionné à l'ouverture : mémorisé, c'est un choix explicite (pas de bascule silencieuse).
  const [initial] = useState(() => preselectedOffice(choices, focusedOffice?.id ?? null));
  const chosen = explicitChoice(picked, initial);
  const selected = selectedOffice(choices, chosen, focusedOffice?.id ?? null);
  const selectedName = choices.find((choice) => choice.id === selected)?.name ?? null;
  const notice = selected === null ? seatNotice(choices, chosen, name) : null;
  const selectedOfficeEntity = offices.find((office) => office.id === selected) ?? null;
  const tools = companyTools.state.status === "ready" ? companyTools.state.tools : null;
  const offeredToolIds =
    tools && selectedOfficeEntity
      ? resolveToolIds(
          selectedOfficeEntity.toolAccess,
          tools.map((tool) => tool.id),
        )
      : [];

  useEffect(() => {
    onErrorChange?.(error !== null);
  }, [error, onErrorChange]);

  // Échap revient au catalogue : la fenêtre (le <dialog>) reste ouverte ; ignoré pendant l'embauche.
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (hireStepEscape({ pending }) === "back") onBack();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (hired) {
      onHired(hired.agent, hired.officeId);
      return;
    }
    if (selected === null || pending) return;
    setPending(true);
    setError(null);
    // Les contrôles vont être désactivés : le focus passe à la zone d'alerte, dans le formulaire.
    errorRef.current?.focus();
    const result = await attemptHire(() => hireAgent(profile.id, selected, model));
    if (result.ok) {
      const access = submittableAccess(toolAccess, offeredToolIds);
      if (access.mode === "inherit") {
        onHired(result.value, selected);
        return;
      }
      const saved = await companyTools.api.setAgentAccess(result.value.id, access);
      reload();
      const outcome = accessSaveOutcome("agent", name, saved);
      if (outcome.status === "saved") {
        onHired(result.value, selected);
        return;
      }
      flushSync(() => {
        setPending(false);
        setHired({ agent: result.value, officeId: selected, access });
        setError(outcome.message);
      });
      errorRef.current?.focus();
      return;
    }
    flushSync(() => {
      setPending(false);
      setError(describeHireFailure(result.error));
    });
    errorRef.current?.focus();
  };

  // Réessai de l'enregistrement des outils de l'agent déjà embauché, avec le même accès.
  const retryAccess = async () => {
    if (!hired || retrying) return;
    setRetrying(true);
    setError(null);
    const saved = await companyTools.api.setAgentAccess(hired.agent.id, hired.access);
    reload();
    const outcome = accessSaveOutcome("agent", name, saved);
    if (outcome.status === "saved") {
      onHired(hired.agent, hired.officeId);
      return;
    }
    flushSync(() => {
      setRetrying(false);
      setError(outcome.message);
    });
    errorRef.current?.focus();
  };

  return (
    <form
      onSubmit={(event) => void submit(event)}
      onKeyDown={escape}
      aria-labelledby={titleId}
      className="flex flex-col gap-5 text-left"
    >
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-5 border-0 p-0">
        <BackToShop id={`${uid}-back`} onBack={onBack} />

        <StepHeader
          initial={card.initial}
          background={card.avatarBackground}
          titleId={titleId}
          title={hireStepTitle(name)}
        >
          {installsLine(profile.pronoun)}
        </StepHeader>

        <div className="flex flex-col gap-2">
          <p className="text-sm text-ink sm:hidden">{card.description}</p>
          <CapabilityList sections={card.permissions} />
        </div>

        <OfficeSeatCards
          legend={`Bureau de ${name}`}
          group={`${uid}-office`}
          choices={choices}
          selected={selected}
          onSelect={(officeId) => {
            setPicked(officeId);
            // Le bureau change : ses outils aussi, la sélection précédente ne vaut plus.
            setToolAccess(INHERIT_TOOL_ACCESS);
          }}
          onBuild={onBuild}
          notice={notice}
        />

        <ModelChoiceGroup
          legend={`Modèle Claude de ${name}`}
          value={model}
          recommended={profile.recommendedModel}
          availability={availability}
          onChange={setPickedModel}
          disabled={hired !== null}
        />

        {!tools && companyTools.state.status === "unavailable" && (
          <p role="note" className="text-sm text-muted">
            {toolsUnavailableNote("agent")}
          </p>
        )}
        {tools && selectedOfficeEntity && (
          <ToolAccessField
            level="agent"
            subjectName={name}
            parent="office"
            companyTools={tools}
            offeredIds={offeredToolIds}
            access={toolAccess}
            onChange={setToolAccess}
            disabled={hired !== null}
          />
        )}

        <div
          id={`${uid}-reminder`}
          className="flex items-start gap-3 rounded-xl bg-warning/10 p-4 text-sm text-warning"
        >
          <HandIcon className="mt-0.5 size-5 shrink-0 text-warning" />
          <div className="flex flex-col gap-1">
            <p>{permissionReminder(name, card.capabilities)}</p>
            {card.commandsNote && <p>{card.commandsNote}</p>}
          </div>
        </div>

        <p
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className={error ? "text-sm font-medium text-danger" : "sr-only"}
        >
          {error}
        </p>

        <div className={STEP_FOOTER}>
          <button
            type="submit"
            disabled={selected === null}
            aria-describedby={`${uid}-reminder`}
            className={STEP_SUBMIT}
          >
            {hired ? (
              "Continuer"
            ) : (
              <>
                <span className="max-sm:hidden">
                  {hireButtonLabel(name, selectedName, pending)}
                </span>
                <span className="sm:hidden">
                  {hireButtonShortLabel(name, selectedName, pending)}
                </span>
              </>
            )}
          </button>
          {hired && (
            <button
              type="button"
              onClick={() => void retryAccess()}
              disabled={retrying}
              className={`min-h-11 rounded-xl border border-line-strong bg-surface2 px-5 py-2 text-sm font-bold text-ink hover:bg-line disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-full ${FOCUS_RING}`}
            >
              {retrying ? "Enregistrement…" : "Réessayer d'enregistrer les outils"}
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
