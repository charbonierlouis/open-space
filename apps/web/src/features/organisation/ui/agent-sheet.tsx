"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BUTTON } from "@/shared/ui/button";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { ArrowLeftIcon } from "@/shared/ui/icons";
import type { Agent } from "../domain/agent";
import {
  APPROVAL_CHOICES,
  canChooseApproval,
  arrivalLabel,
  describeAgentFailure,
  effectiveOfficeId,
  failureAfterEdit,
  firstInvalidAgentField,
  formFromAgent,
  isSheetEditable,
  officeChoices,
  officeSelectValue,
  pendingChanges,
  rebaseForm,
  saveLabel,
  sheetEscape,
  UNSAVED_CHANGES_MESSAGE,
  viewPost,
  type AgentFailureView,
  type AgentForm,
  type AgentShownField,
} from "./agent-sheet-view";
import { AgentOfficeGuidelines } from "./agent-office-guidelines";
import { AgentModelSection } from "./agent-model-section";
import { AgentPermissionsSection } from "./agent-permissions-section";
import { AGENT_NAME_HINT } from "./agent-prompt-hint";
import { AgentToolsSection } from "./agent-tools-section";
import { ColorPalette } from "./color-palette";
import { leavingGroupsNotice } from "./agent-groups-view";
import { avatarBackground } from "./office-cards-view";
import { useOrganisation } from "./organisation-provider";
import type { TeamFocusRegistry } from "./team-focus";

const input =
  "min-h-11 w-full rounded-xl border border-line-strong bg-night px-3 py-2 text-sm text-ink aria-[invalid=true]:border-danger " +
  FOCUS_RING;
const label = "mb-1.5 block text-sm font-bold";
const errorText = "mt-1 text-sm text-danger";

type Target = AgentShownField | "heading" | "save";

/**
 * Fiche d'un agent, dans le tiroir : en-tête (avatar, bureau, arrivée, « Voir son poste »), champs
 * modifiables (prénom, métier, couleur, bureau, façon de travailler, personnalité et consignes),
 * « Enregistrer · N modifications » (actif seulement s'il y a un changement) et « Renvoyer X ».
 * « Enregistrer » envoie tout en un seul appel (configuration et bureau). `hidden` : la confirmation du renvoi est affichée par-dessus ;
 * la fiche reste montée pour garder la saisie si l'on renonce.
 */
export function AgentSheet({
  agent,
  hidden,
  registry,
  onBack,
  onAskDismiss,
  onViewPost,
  onPendingChange,
  closeAttempt,
  onOpenOffices,
  embedded = false,
}: {
  agent: Agent;
  hidden: boolean;
  /** Le bouton « Mon équipe » est fourni par l'habillage (hors onglets) : pas de doublon ici. */
  embedded?: boolean;
  registry: TeamFocusRegistry;
  onBack: () => void;
  onAskDismiss: () => void;
  /** Après « Voir son poste » : l'appelant ferme le tiroir s'il cache la scène (feuille modale). */
  onViewPost: () => void;
  /** Dit à la coque si la fiche a des modifications non enregistrées (garde de fermeture du tiroir). */
  onPendingChange: (pending: boolean) => void;
  /** Compteur des tentatives de fermeture retenues par la garde : chacune affiche l'avertissement. */
  closeAttempt: number;
  /** Ouvre « Mes bureaux » (lien vers le réglage des outils du bureau). */
  onOpenOffices?: () => void;
}) {
  const { offices, agentsByOffice, groups, focusOffice, updateAgent } = useOrganisation();
  const uid = useId();
  // Le CEO (agent système) n'a pas de fiche modifiable ; son bureau ne se choisit pas.
  const editable = isSheetEditable(agent);
  const [form, setForm] = useState<AgentForm>(() => formFromAgent(agent));
  // L'agent sur lequel `form` est basé : une relecture (autre onglet, enregistrement) en apporte un nouveau.
  const [base, setBase] = useState(agent);
  const [unsaved, setUnsaved] = useState<string | null>(null);
  const [seenAttempt, setSeenAttempt] = useState(closeAttempt);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AgentFailureView | null>(null);
  const [saved, setSaved] = useState(false);
  // Lu une fois : « l'année en cours » ne change pas pendant que la fiche est ouverte.
  const [now] = useState(() => Date.now());
  const heading = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  // Où mettre le focus à la fin d'un envoi : les contrôles désactivés le font perdre au navigateur.
  const focusAfter = useRef<Target | null>(null);

  if (base !== agent) {
    // Champs non touchés : nouvelle valeur ; champs touchés : la saisie reste (ajustement pendant le rendu).
    setForm((current) => rebaseForm(formFromAgent(base), current, agent));
    setBase(agent);
  }

  if (seenAttempt !== closeAttempt) {
    // Fermeture retenue par la garde (ajustement pendant le rendu) : même avertissement qu'avec Échap.
    setSeenAttempt(closeAttempt);
    setUnsaved(UNSAVED_CHANGES_MESSAGE);
  }

  // Le bureau envoyé est celui affiché : un bureau disparu revient à celui de l'agent.
  const officeId = effectiveOfficeId(form.officeId, agent, offices);
  const changes = pendingChanges(agent, { ...form, officeId });
  // Un groupe appartient à un bureau : le quitter fait sortir de ses groupes (#414).
  const leavingNotice = leavingGroupsNotice(agent, officeId, groups);
  // Le brouillon des droits (#203) compte comme une modification non enregistrée.
  const [levelsDirty, setLevelsDirty] = useState(false);
  const hasChanges = changes.count > 0 || levelsDirty;
  useEffect(() => {
    onPendingChange(hasChanges);
    return () => onPendingChange(false);
  }, [hasChanges, onPendingChange]);
  const office = offices.find((known) => known.id === agent.officeId) ?? null;
  const post = viewPost(agent, offices);
  const errors = failure?.fields ?? {};

  useEffect(() => {
    if (pending || focusAfter.current === null) return;
    const target = focusAfter.current;
    focusAfter.current = null;
    if (target === "heading") heading.current?.focus();
    else if (target === "save") saveButton.current?.focus();
    else {
      const element = document.getElementById(`${uid}-${target}`);
      if (element instanceof HTMLFieldSetElement) {
        (
          element.querySelector<HTMLInputElement>("input:checked") ??
          element.querySelector<HTMLInputElement>("input")
        )?.focus();
      } else element?.focus();
    }
  }, [pending, uid]);

  const edit = (patch: Partial<AgentForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaved(false);
    setUnsaved(null);
    // L'erreur d'un champ corrigé disparaît tout de suite.
    setFailure((current) => failureAfterEdit(current, Object.keys(patch) as (keyof AgentForm)[]));
  };

  // Échap avec des modifications non enregistrées : le tiroir reste ouvert et on l'annonce.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const outcome = sheetEscape(changes.count);
    if (outcome.close) return;
    event.preventDefault();
    setUnsaved(outcome.announce);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (pending || changes.count === 0) return;
    setPending(true);
    setFailure(null);
    setSaved(false);
    setUnsaved(null);
    const result = await updateAgent(agent.id, {
      changes: changes.changes,
      ...(changes.officeId === undefined ? {} : { officeId: changes.officeId }),
    });
    if (result.ok) {
      // La fiche reprend la forme normalisée renvoyée par le serveur.
      setForm(formFromAgent(result.value));
      setSaved(true);
      focusAfter.current = "heading";
    } else {
      const view = describeAgentFailure(result.error, "save", agent.name);
      setFailure(view);
      focusAfter.current = firstInvalidAgentField(view.fields) ?? "save";
    }
    setPending(false);
  };

  const describedBy = (field: AgentShownField, ...more: string[]) =>
    [errors[field] ? `${uid}-${field}-err` : null, ...more].filter(Boolean).join(" ") || undefined;

  return (
    <div
      hidden={hidden}
      onKeyDown={onKeyDown}
      className="flex flex-col gap-5 px-6 pt-3 pb-0 max-sm:px-5"
    >
      {!embedded && (
        <div className="pr-12">
          <button
            type="button"
            ref={(element) => registry.sheetBack(element)}
            aria-describedby={`${uid}-title`}
            onClick={onBack}
            className={`-ml-2 flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-bold text-accent hover:bg-accent/10 ${FOCUS_RING}`}
          >
            <ArrowLeftIcon className="size-4" />
            Mon équipe
          </button>
        </div>
      )}

      <section aria-labelledby={`${uid}-title`} className="flex items-center gap-4">
        <span
          aria-hidden="true"
          style={{
            background: avatarBackground(agent.appearance.color),
            boxShadow: `inset 0 0 0 3px ${agent.appearance.color}`,
          }}
          className="flex size-16 shrink-0 items-center justify-center rounded-full text-2xl font-bold text-night"
        >
          {agent.name.trim().charAt(0).toLocaleUpperCase("fr") || "?"}
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={`${uid}-title`}
            ref={(element) => {
              heading.current = element;
              registry.sheetHeading(element);
            }}
            tabIndex={-1}
            className="truncate text-2xl font-bold outline-none"
          >
            {agent.name}
          </h2>
          <p className="truncate text-sm text-muted">{agent.role}</p>
          <p className="text-sm text-muted">
            {office ? `${office.name} · ` : ""}
            {arrivalLabel(agent.createdAt, now)}
          </p>
        </div>
      </section>

      <div>
        <button
          type="button"
          aria-disabled={post.officeId === null}
          aria-describedby={post.explanation ? `${uid}-post-help` : undefined}
          onClick={() => {
            if (post.officeId === null) return;
            focusOffice(post.officeId);
            onViewPost();
          }}
          className={BUTTON.secondary}
        >
          Voir son poste
        </button>
        {post.explanation && (
          <p id={`${uid}-post-help`} className="mt-1 text-sm text-muted">
            {post.explanation}
          </p>
        )}
      </div>

      <form onSubmit={(event) => void save(event)} className="flex flex-col gap-5" noValidate>
        <fieldset
          disabled={pending || !editable}
          className="flex min-w-0 flex-col gap-5 border-0 p-0"
        >
          <div>
            <label htmlFor={`${uid}-name`} className={label}>
              Prénom
            </label>
            <input
              id={`${uid}-name`}
              value={form.name}
              onChange={(event) => edit({ name: event.target.value })}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={describedBy("name")}
              autoComplete="off"
              className={input}
            />
            <p id={`${uid}-name-err`} role="alert" className={errors.name ? errorText : "sr-only"}>
              {errors.name}
            </p>
          </div>

          <div>
            <label htmlFor={`${uid}-role`} className={label}>
              Métier
            </label>
            <input
              id={`${uid}-role`}
              value={form.role}
              onChange={(event) => edit({ role: event.target.value })}
              aria-invalid={errors.role ? true : undefined}
              aria-describedby={describedBy("role")}
              autoComplete="off"
              className={input}
            />
            <p id={`${uid}-role-err`} role="alert" className={errors.role ? errorText : "sr-only"}>
              {errors.role}
            </p>
          </div>

          <fieldset
            id={`${uid}-color`}
            aria-describedby={describedBy("color")}
            className="min-w-0 border-0 p-0"
          >
            <legend className={label}>Couleur</legend>
            <ColorPalette
              value={form.color}
              saved={agent.appearance.color}
              onChange={(color) => edit({ color })}
            />
            <p
              id={`${uid}-color-err`}
              role="alert"
              className={errors.color ? errorText : "sr-only"}
            >
              {errors.color}
            </p>
          </fieldset>

          <div>
            <label htmlFor={`${uid}-office`} className={label}>
              Bureau
            </label>
            <select
              id={`${uid}-office`}
              value={officeSelectValue(officeId, offices)}
              onChange={(event) => edit({ officeId: event.target.value })}
              aria-describedby={`${uid}-office-help`}
              className={input}
            >
              {officeSelectValue(officeId, offices) === "" && (
                <option value="" disabled>
                  Choisir un bureau
                </option>
              )}
              {officeChoices(offices, agentsByOffice, agent).map((choice) => (
                <option key={choice.id} value={choice.id} disabled={choice.disabled}>
                  {choice.name} · {choice.seatsLabel}
                  {choice.note ? ` · ${choice.note}` : ""}
                  {choice.current ? " · actuel" : ""}
                </option>
              ))}
            </select>
            <p id={`${uid}-office-help`} className="mt-1 text-xs text-muted">
              Changer de bureau place l&apos;agent au premier poste libre.
            </p>
            <p
              role="status"
              className={leavingNotice ? "mt-1 text-sm font-medium text-warning" : "sr-only"}
            >
              {leavingNotice}
            </p>
          </div>

          {canChooseApproval(agent) && (
            <fieldset
              id={`${uid}-toolApproval`}
              aria-describedby={describedBy("toolApproval")}
              className="min-w-0 border-0 p-0"
            >
              <legend className={label}>Façon de travailler</legend>
              <div className="flex flex-col gap-2">
                {APPROVAL_CHOICES.map((choice) => (
                  <label
                    key={choice.value}
                    className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line-strong p-3 has-checked:border-accent has-checked:bg-accent/10 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
                  >
                    <input
                      type="radio"
                      name={`${uid}-approval`}
                      value={choice.value}
                      checked={form.toolApproval === choice.value}
                      onChange={() => edit({ toolApproval: choice.value })}
                      className="mt-0.5 size-5 shrink-0 accent-accent"
                    />
                    <span>
                      <span className="block text-sm font-bold">{choice.label}</span>
                      <span className="block text-sm text-muted">{choice.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p
                id={`${uid}-toolApproval-err`}
                role="alert"
                className={errors.toolApproval ? errorText : "sr-only"}
              >
                {errors.toolApproval}
              </p>
            </fieldset>
          )}

          <AgentOfficeGuidelines agent={agent} offices={offices} onOpenOffices={onOpenOffices} />

          <div>
            <label htmlFor={`${uid}-systemPrompt`} className={label}>
              Personnalité et consignes
            </label>
            <textarea
              id={`${uid}-systemPrompt`}
              rows={6}
              value={form.systemPrompt}
              onChange={(event) => edit({ systemPrompt: event.target.value })}
              aria-invalid={errors.systemPrompt ? true : undefined}
              aria-describedby={describedBy("systemPrompt", `${uid}-prompt-help`)}
              className={input}
            />
            <p id={`${uid}-prompt-help`} className="mt-1 text-xs text-muted">
              Comment l&apos;agent se comporte et ce qu&apos;il doit respecter. {AGENT_NAME_HINT}
            </p>
            <p
              id={`${uid}-systemPrompt-err`}
              role="alert"
              className={errors.systemPrompt ? errorText : "sr-only"}
            >
              {errors.systemPrompt}
            </p>
          </div>
        </fieldset>

        <div className="sticky bottom-0 z-10 -mx-6 flex flex-col gap-2 border-t border-line bg-surface px-6 pt-3 pb-3 max-sm:-mx-5 max-sm:px-5">
          {failure?.message && (
            <p role="alert" className="text-sm font-medium text-danger">
              {failure.message}
            </p>
          )}
          <p
            role="status"
            className={
              unsaved
                ? "text-sm font-medium text-warning"
                : saved
                  ? "text-sm font-medium text-success"
                  : "sr-only"
            }
          >
            {unsaved ?? (saved ? "Modifications enregistrées." : "")}
          </p>
          {editable ? (
            <button
              ref={saveButton}
              type="submit"
              disabled={pending || changes.count === 0}
              className={`${BUTTON.primary} w-full`}
            >
              {pending ? "Enregistrement…" : saveLabel(changes.count)}
            </button>
          ) : (
            <p className="text-sm text-muted">
              Le CEO est un agent système : sa fiche n&apos;est pas modifiable et il ne peut pas
              être renvoyé.
            </p>
          )}
        </div>
      </form>

      <AgentModelSection agent={agent} />

      <AgentPermissionsSection agent={agent} onDirtyChange={setLevelsDirty} />

      <AgentToolsSection agent={agent} onOpenOffices={onOpenOffices} />

      {editable && (
        <div className="border-t border-line pt-4 pb-6">
          <button
            type="button"
            ref={(element) => registry.dismissButton(element)}
            disabled={pending}
            onClick={onAskDismiss}
            className={`${BUTTON.discrete} w-full text-danger`}
          >
            Renvoyer {agent.name}
          </button>
        </div>
      )}
    </div>
  );
}
