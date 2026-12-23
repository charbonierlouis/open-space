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
import { CARD, CHOICE_INPUT, FIELD } from "@/shared/ui/surface";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { PlusIcon, WarningIcon } from "@/shared/ui/icons";
import { ColorPalette } from "./color-palette";
import {
  NAME_HELP,
  SOURCE_GONE,
  attemptDuplicate,
  createdCopyMessage,
  createdCopyName,
  describeDuplicateFailure,
  duplicateButtonLabel,
  duplicateButtonShortLabel,
  duplicateNameState,
  duplicateStepSubtitle,
  duplicateStepTitle,
  duplicationLabels,
  duplicationRights,
  duplicationTools,
  duplicationWarning,
  initialInk,
  proposedName,
  refusedName,
  rememberUncertain,
  sameColorWarning,
  seatLine,
  toolsOriginLine,
  toolsUnavailableCopyNote,
  type NameRefusal,
  type UncertainAttempts,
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
import { useOrganisation } from "./organisation-provider";
import { BackToShop, STEP_FOOTER, STEP_SUBMIT } from "./step-parts";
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
  const { status, offices, agentsByOffice, focusedOffice, duplicateAgent, refresh } =
    useOrganisation();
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
  const [refusal, setRefusal] = useState<NameRefusal | null>(null);
  // La liste du moment du refus est notée au premier rendu qui le suit (après la relecture).
  if (refusal && refusal.seen === null) setRefusal({ ...refusal, seen: agentsByOffice });
  const rejected = refusedName(refusal, agentsByOffice);
  const [color, setColor] = useState(opened.color);
  const [picked, setPicked] = useState<Id | null>(null);
  const [pickedModel, setPickedModel] = useState<ModelChoice | null>(null);
  const [toolOverride, setToolOverride] = useState<ToolAccess | null>(null);
  const [pending, setPending] = useState(false);
  // Deux soumissions avant le rerendu verraient toutes deux `pending` faux.
  const submitting = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceRefused, setSourceRefused] = useState(false);
  // Envois restés sans réponse, conservés d'un envoi à l'autre.
  const [uncertain, setUncertain] = useState<UncertainAttempts | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const uid = useId();
  const availability = useModelAvailability();
  const companyTools = useCompanyTools();

  const nameState = duplicateNameState({
    typed,
    proposal,
    reserved: reservedAgentNames(agents, profiles),
    rejected,
  });
  const created = createdCopyName(agents, uncertain);
  // Pendant la création (ou après une réponse perdue), la copie est dans la liste : son propre nom
  // ne doit pas paraître « pris ».
  const quiet = pending || created !== null;
  const nameInvalid = !quiet && nameState.invalid;
  const nameMessage = quiet ? null : nameState.message;
  const sourceGone = sourceRefused || (!pending && status === "ready" && !live);
  const alert = created !== null ? createdCopyMessage(created) : sourceGone ? SOURCE_GONE : error;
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
            copyName: nameState.value,
          }),
        }
      : null;
  const rights = duplicationRights(source);
  const sameColor = sameColorWarning(color, source);
  const notice =
    selected === null && choices.length > 0 ? seatNotice(choices, chosen, copyName) : null;

  useEffect(() => {
    onErrorChange?.(alert !== null || rejected !== null);
  }, [alert, rejected, onErrorChange]);

  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (hireStepEscape({ pending }) === "back") onBack();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current || selected === null || !nameState.usable || sourceGone) return;
    if (created !== null) return;
    submitting.current = true;
    const name = nameState.value.trim();
    setPending(true);
    setError(null);
    errorRef.current?.focus();
    let known = agents;
    if (uncertain) {
      // La copie d'un envoi resté sans réponse existe peut-être : relire avant d'en demander une autre.
      known = Object.values((await refresh()).agentsByOffice).flat();
      if (createdCopyName(known, uncertain) !== null) {
        submitting.current = false;
        flushSync(() => setPending(false));
        errorRef.current?.focus();
        return;
      }
    }
    const knownIds = new Set(known.map((agent) => agent.id));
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
    // La liste des outils a pu changer elle aussi : la sélection se réduira à ce qui reste offert.
    if (failure.target === "tools") {
      const listed = await companyTools.api.list();
      if (listed.ok) companyTools.setTools(() => listed.value);
    }
    flushSync(() => {
      setPending(false);
      if (failure.target === "name") setRefusal({ name, seen: null });
      else if (failure.target === "source") setSourceRefused(true);
      else setError(failure.message);
      if (result.error.kind === "unavailable") {
        setUncertain((previous) => rememberUncertain(previous, name, knownIds));
      }
    });
    // Une alerte affichée (dont « déjà dans votre équipe ») prime sur le champ Nom.
    const alerted = errorRef.current?.textContent;
    (failure.target === "name" && !alerted ? nameRef : errorRef).current?.focus();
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

        <div className="flex items-center gap-4">
          <span
            aria-hidden="true"
            className="flex size-14 shrink-0 items-center justify-center rounded-full text-xl font-bold"
            style={{ background: color, color: initialInk(color) }}
          >
            {nameState.value.trim().charAt(0).toLocaleUpperCase("fr") || "?"}
          </span>
          <div className="min-w-0">
            <h3 id={titleId} tabIndex={-1} className="text-xl font-bold break-words">
              {duplicateStepTitle(source.name)}
            </h3>
            <p className="text-sm text-muted">{duplicateStepSubtitle(source.role)}</p>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-name`} className="text-sm font-bold">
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
            aria-invalid={nameInvalid}
            aria-describedby={`${uid}-name-message`}
            className={FIELD}
          />
          <p
            id={`${uid}-name-message`}
            role="status"
            className={`text-xs ${nameInvalid ? "font-medium text-danger" : "text-muted"}`}
          >
            {nameMessage ?? NAME_HELP}
          </p>
        </div>

        <fieldset aria-describedby={`${uid}-color-warning`} className="min-w-0 border-0 p-0">
          <legend className="mb-2 text-sm font-bold">Couleur</legend>
          <ColorPalette
            value={color}
            saved={source.appearance.color}
            savedName={`Couleur de ${source.name}`}
            onChange={setColor}
          />
          <p
            id={`${uid}-color-warning`}
            role="status"
            className={sameColor ? "mt-2 text-sm font-medium text-warning" : "sr-only"}
          >
            {sameColor}
          </p>
        </fieldset>

        <fieldset className="flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-2 text-sm font-bold">{labels.office}</legend>
          {choices.map((choice) => (
            <label
              key={choice.id}
              className={`${CARD} flex items-center gap-3 has-checked:border-accent has-checked:shadow-[inset_0_0_0_1px_var(--color-accent)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus ${
                choice.full ? "cursor-not-allowed text-muted" : "cursor-pointer"
              }`}
            >
              <input
                type="radio"
                name={`${uid}-office`}
                value={choice.id}
                checked={selected === choice.id}
                disabled={choice.full}
                onChange={() => {
                  setPicked(choice.id);
                  // Le bureau change : la sélection repart des outils de la source.
                  setToolOverride(null);
                }}
                className={CHOICE_INPUT}
              />
              <span className="flex min-w-0 flex-col">
                <span className="text-sm font-bold break-words">{choice.name}</span>
                <span className="text-xs break-words text-muted">{seatLine(choice)}</span>
              </span>
            </label>
          ))}
          <button
            type="button"
            onClick={onBuild}
            className={`flex min-h-11 items-center gap-2 self-start rounded-xl px-3 py-2 text-sm font-bold text-accent hover:bg-accent/10 ${FOCUS_RING}`}
          >
            <PlusIcon className="size-4" />
            Ouvrir un nouveau bureau
          </button>
          {notice !== null && (
            <p role="status" className="text-sm font-medium text-warning">
              {notice}
            </p>
          )}
        </fieldset>

        <ModelChoiceGroup
          legend={labels.model}
          value={pickedModel ?? modelChoiceOf(source.model)}
          recommended={null}
          availability={availability}
          onChange={setPickedModel}
        />

        {target && companyTools.state.status === "unavailable" && (
          <p role="note" className="text-sm text-muted">
            {toolsUnavailableCopyNote(source.name)}
          </p>
        )}
        <div className="flex flex-col gap-2 empty:hidden">
          {tools && target && (
            <ToolAccessField
              level="agent"
              subjectName={copyName}
              title={labels.tools}
              description={toolsOriginLine(source.name, target.name)}
              parent="office"
              companyTools={tools.company}
              offeredIds={tools.offeredIds}
              access={tools.access}
              onChange={setToolOverride}
            />
          )}
          {/* Toujours présent : une zone créée avec son texte n'est pas annoncée. */}
          <p
            role="status"
            className={
              tools?.notice
                ? "flex items-start gap-3 rounded-xl border border-warning p-3 text-sm text-warning"
                : "sr-only"
            }
          >
            {tools?.notice && <WarningIcon className="size-5 shrink-0" />}
            {tools?.notice}
          </p>
        </div>

        <section aria-labelledby={`${uid}-rights-title`} className={`${CARD} flex flex-col gap-2`}>
          <h4 id={`${uid}-rights-title`} className="text-sm font-bold">
            Droits copiés depuis {source.name}
          </h4>
          <dl className="flex flex-col gap-2">
            {rights.map((group) => (
              <div key={group.title}>
                <dt className="text-xs text-muted">{group.title}</dt>
                <dd className="text-sm break-words">{group.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="flex items-start gap-3 rounded-xl border border-warning p-3 text-sm text-warning">
          <WarningIcon className="size-5 shrink-0" />
          <p id={`${uid}-warning`}>{duplicationWarning({ source, copyName: nameState.value })}</p>
        </div>

        <div
          className={
            alert
              ? "flex items-start gap-3 rounded-xl border border-danger p-3 text-sm text-danger"
              : "sr-only"
          }
        >
          {alert && <WarningIcon className="size-5 shrink-0" />}
          <p ref={errorRef} tabIndex={-1} role="alert">
            {alert}
          </p>
        </div>

        <div className={STEP_FOOTER}>
          <button
            type="submit"
            disabled={selected === null || !nameState.usable || sourceGone || created !== null}
            aria-describedby={`${uid}-warning`}
            className={`flex items-center justify-center gap-2 ${STEP_SUBMIT}`}
          >
            {pending && (
              <span
                aria-hidden="true"
                className="size-4 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin"
              />
            )}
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
