"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import type { Id } from "@open-space/shared/domain";
import type { Agent } from "../domain/agent";
import { reservedAgentNames } from "../domain/agent-name-proposal";
import { MAX_NAME_LENGTH } from "../domain/entity";
import { modelChoiceOf, type ModelChoice } from "../domain/model-choice";
import type { RecruitmentProfile } from "../domain/recruitment-catalogue";
import type { ToolAccess } from "../domain/tool-access";
import { ColorPalette } from "./color-palette";
import {
  attemptDuplicate,
  describeDuplicateFailure,
  duplicateButtonLabel,
  duplicateButtonShortLabel,
  duplicateNameState,
  duplicateStepTitle,
  duplicationLabels,
  duplicationRights,
  duplicationTools,
  proposedName,
  sameColorWarning,
  toolsUnavailableCopyNote,
} from "./duplicate-step-view";
import {
  explicitChoice,
  hireStepEscape,
  preselectedOffice,
  seatChoices,
  seatNotice,
  selectedOffice,
} from "./hire-step-view";
import { useModelAvailability } from "./model-availability-context";
import { ModelChoiceGroup } from "./model-choice-group";
import { avatarBackground } from "./office-cards-view";
import { useOrganisation } from "./organisation-provider";
import { BackToShop, OfficeSeatCards, StepHeader, STEP_FOOTER, STEP_SUBMIT } from "./step-parts";
import { ToolAccessField } from "./tool-access-field";
import { useCompanyTools } from "./use-company-tools";

/**
 * Étape « Dupliquer X » (#444) : nom et couleur proposés, bureau, modèle, outils et rappel des droits
 * réels de la source, puis « Créer Y dans « Bureau » ». La copie et ses outils partent en une requête ;
 * un échec reste ici, saisie conservée.
 */
export function DuplicateStep({
  opened,
  profiles,
  profilesLoaded,
  titleId,
  onBack,
  onBuild,
  onHired,
  onErrorChange,
}: {
  /** Figé à l'ouverture : la source (instantané), la couleur proposée et le tirage du prénom. */
  opened: { readonly source: Agent; readonly color: string; readonly draw: number };
  /** Profils de « Mes agents » : leurs noms sont réservés. */
  profiles: readonly RecruitmentProfile[];
  profilesLoaded: boolean;
  titleId: string;
  onBack: () => void;
  onBuild: () => void;
  onHired: (agent: Agent, officeId: Id) => void;
  /** L'étape porte (ou non) un message d'échec : la boutique la garde montée tant qu'elle en porte un. */
  onErrorChange?: (failed: boolean) => void;
}) {
  const { offices, agentsByOffice, focusedOffice, duplicateAgent } = useOrganisation();
  const agents = Object.values(agentsByOffice).flat();
  // La source telle qu'elle est maintenant ; si elle disparaît, sa dernière version connue.
  const live = agents.find((agent) => agent.id === opened.source.id);
  const [seen, setSeen] = useState(opened.source);
  if (live && live !== seen) setSeen(live);
  const source = live ?? seen;

  // Prénom tiré une seule fois, quand les profils à éviter sont lus.
  const [proposal, setProposal] = useState<string | null | undefined>(undefined);
  if (proposal === undefined && profilesLoaded) {
    setProposal(proposedName({ agents, profiles, draw: opened.draw }));
  }
  const [typed, setTyped] = useState<string | null>(null);
  const [rejectedName, setRejectedName] = useState<string | null>(null);
  const [color, setColor] = useState(opened.color);
  const [picked, setPicked] = useState<Id | null>(null);
  const [pickedModel, setPickedModel] = useState<ModelChoice | null>(null);
  const [toolOverride, setToolOverride] = useState<ToolAccess | null>(null);
  const [pending, setPending] = useState(false);
  // Deux soumissions avant le rerendu verraient toutes deux `pending` faux.
  const submitting = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const availability = useModelAvailability();
  const companyTools = useCompanyTools();

  const nameState = duplicateNameState({
    typed,
    proposal,
    reserved: reservedAgentNames(agents, profiles),
    rejected: rejectedName,
  });
  // Pendant la création, la copie rejoint la liste : son propre nom ne doit pas paraître « pris ».
  const nameMessage = pending ? null : nameState.message;
  const copyName = nameState.value.trim() || "la copie";
  const labels = duplicationLabels(nameState.value);

  const choices = seatChoices(offices, agentsByOffice);
  const [initial] = useState(() => preselectedOffice(choices, focusedOffice?.id ?? null));
  const chosen = explicitChoice(picked, initial);
  const selected = selectedOffice(choices, chosen, focusedOffice?.id ?? null);
  const selectedName = choices.find((choice) => choice.id === selected)?.name ?? null;
  const target = offices.find((office) => office.id === selected) ?? null;
  const tools =
    companyTools.state.status === "ready" && target
      ? {
          company: companyTools.state.tools,
          ...duplicationTools({
            companyTools: companyTools.state.tools,
            source,
            sourceOffice: offices.find((office) => office.id === source.officeId) ?? null,
            targetOffice: target,
            override: toolOverride,
          }),
        }
      : null;
  const rights = duplicationRights(source);
  const warning = sameColorWarning(color, source);

  useEffect(() => {
    onErrorChange?.(error !== null || rejectedName !== null);
  }, [error, rejectedName, onErrorChange]);

  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (hireStepEscape({ pending }) === "back") onBack();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || selected === null || !nameState.usable) return;
    submitting.current = true;
    const name = nameState.value.trim();
    setPending(true);
    setError(null);
    errorRef.current?.focus();
    // Modèle et outils non modifiés : le serveur reprend ceux de la source au moment de la validation.
    const result = await attemptDuplicate(() =>
      duplicateAgent(source.id, {
        officeId: selected,
        name,
        color,
        ...(pickedModel === null ? {} : { model: pickedModel }),
        ...(toolOverride === null || tools === null ? {} : { toolAccess: tools.access }),
      }),
    );
    if (result.ok) {
      onHired(result.value, selected);
      return;
    }
    submitting.current = false;
    const failure = describeDuplicateFailure(result.error);
    flushSync(() => {
      setPending(false);
      if (failure.target === "name") setRejectedName(name);
      else setError(failure.message);
    });
    (failure.target === "name" ? nameRef : errorRef).current?.focus();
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
          initial={nameState.value.trim().charAt(0).toLocaleUpperCase("fr") || "?"}
          background={avatarBackground(color)}
          titleId={titleId}
          title={duplicateStepTitle(source.name)}
        >
          La copie garde son rôle, ses consignes, ses droits et sa façon de travailler. Elle
          n&apos;est pas ajoutée à la boutique.
        </StepHeader>

        <div>
          <label htmlFor={`${uid}-name`} className="mb-1 block text-sm font-bold">
            Nom
          </label>
          <input
            ref={nameRef}
            id={`${uid}-name`}
            value={nameState.value}
            onChange={(event) => setTyped(event.target.value)}
            maxLength={MAX_NAME_LENGTH}
            required
            autoComplete="off"
            aria-invalid={nameMessage !== null || undefined}
            aria-describedby={`${uid}-name-message`}
            className="min-h-11 w-full rounded-xl border border-line-strong bg-surface2 px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-invalid:border-danger"
          />
          <p
            id={`${uid}-name-message`}
            role="status"
            className={nameMessage ? "mt-1 text-sm font-medium text-danger" : "sr-only"}
          >
            {nameMessage}
          </p>
        </div>

        <fieldset aria-describedby={`${uid}-color-warning`} className="min-w-0 border-0 p-0">
          <legend className="mb-1 text-sm font-bold">Couleur</legend>
          <ColorPalette
            value={color}
            saved={source.appearance.color}
            savedName={`Couleur de ${source.name}`}
            onChange={setColor}
          />
          <p
            id={`${uid}-color-warning`}
            role="status"
            className={warning ? "mt-1 text-sm font-medium text-warning" : "sr-only"}
          >
            {warning}
          </p>
        </fieldset>

        <OfficeSeatCards
          legend={labels.office}
          group={`${uid}-office`}
          choices={choices}
          selected={selected}
          onSelect={(officeId) => {
            setPicked(officeId);
            // Le bureau change : la sélection repart des outils de la source.
            setToolOverride(null);
          }}
          onBuild={onBuild}
          notice={selected === null ? seatNotice(choices, chosen, copyName) : null}
        />

        <ModelChoiceGroup
          legend={labels.model}
          value={pickedModel ?? modelChoiceOf(source.model)}
          recommended={null}
          availability={availability}
          onChange={setPickedModel}
        />

        {companyTools.state.status === "unavailable" && (
          <p role="note" className="text-sm text-muted">
            {toolsUnavailableCopyNote(source.name)}
          </p>
        )}
        <p role="status" className={tools?.notice ? "text-sm font-medium text-warning" : "sr-only"}>
          {tools?.notice}
        </p>
        {tools && (
          <ToolAccessField
            level="agent"
            subjectName={copyName}
            title={labels.tools}
            parent="office"
            companyTools={tools.company}
            offeredIds={tools.offeredIds}
            access={tools.access}
            onChange={setToolOverride}
          />
        )}

        <section
          id={`${uid}-rights`}
          aria-labelledby={`${uid}-rights-title`}
          className="flex flex-col gap-2 rounded-xl border border-line bg-surface2 p-4 text-sm"
        >
          <h4 id={`${uid}-rights-title`} className="font-bold">
            Ce que la copie pourra faire
          </h4>
          <ul className="flex flex-col gap-1">
            {rights.rows.map((row) => (
              <li key={row.capability} className="flex flex-wrap justify-between gap-x-3">
                <span>{row.label}</span>
                <span className={row.status === "Automatique" ? "font-bold text-warning" : ""}>
                  {row.status}
                </span>
              </li>
            ))}
            {rights.skills.map((skill) => (
              <li key={skill.name} className="flex flex-wrap justify-between gap-x-3">
                <span className="break-all">Skill {skill.name}</span>
                <span className={skill.status === "Automatique" ? "font-bold text-warning" : ""}>
                  {skill.status}
                </span>
              </li>
            ))}
          </ul>
          {rights.automatic !== null && (
            <p className="font-medium text-warning">{rights.automatic}</p>
          )}
        </section>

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
            disabled={selected === null || !nameState.usable}
            aria-describedby={`${uid}-rights`}
            className={STEP_SUBMIT}
          >
            <span className="max-sm:hidden">
              {duplicateButtonLabel(nameState.value, selectedName, pending)}
            </span>
            <span className="sm:hidden">
              {duplicateButtonShortLabel(nameState.value, selectedName, pending)}
            </span>
          </button>
        </div>
      </fieldset>
    </form>
  );
}
