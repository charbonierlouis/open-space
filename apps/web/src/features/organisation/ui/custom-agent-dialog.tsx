"use client";

import { useId, useState, type FormEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { OrganisationApiFailure } from "../application/organisation-api";
import type { CustomProfileDraft } from "../domain/custom-profile";
import type { Result } from "../domain/result";
import { AGENT_NAME_HINT } from "./agent-prompt-hint";
import { CapabilityList } from "./capability-list";
import { ColorPalette } from "./color-palette";
import { useModelAvailability } from "./model-availability-context";
import { ModelChoiceGroup } from "./model-choice-group";
import {
  CAPABILITIES_HINT,
  CAPABILITY_CHOICES,
  capabilityBadge,
  STARTER_TEMPLATES,
  applyTemplate,
  describeCreationFailure,
  emptyForm,
  formToDraft,
  previewCard,
  toggleCapability,
  type CreationErrors,
} from "./custom-agent-form-view";

/** Couleurs des étiquettes : l'état est toujours écrit, la couleur ne fait que l'appuyer. */
const BADGE_STYLES = {
  Automatique: "bg-success/10 text-success",
  "Vous demande avant": "bg-warning/10 text-warning",
  Jamais: "bg-line text-ink",
} as const;

const field =
  "min-h-11 w-full rounded-xl border border-line-strong bg-night px-3 py-2 text-sm text-ink aria-[invalid=true]:border-danger " +
  FOCUS_RING;

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-sm font-medium text-danger">
      {message}
    </p>
  );
}

/**
 * Fenêtre « Créer un agent » : nom et métier, façon de travailler (avec des modèles de départ), ce
 * qu'il peut faire (Libre / Vous demande avant), modèle Claude et couleur, avec l'aperçu en direct de sa
 * carte. Les règles de saisie sont celles du domaine, rendues par l'API (message sous le champ).
 */
export function CustomAgentDialog({
  onCreate,
  onClose,
}: {
  onCreate: (draft: CustomProfileDraft) => Promise<Result<unknown, OrganisationApiFailure>>;
  onClose: () => void;
}) {
  const uid = useId();
  const [form, setForm] = useState(emptyForm);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<CreationErrors>({ fields: {}, general: null });
  const preview = previewCard(form);
  const availability = useModelAvailability();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    const result = await onCreate(formToDraft(form, availability));
    // En cas de succès, le parent ferme la fenêtre : rien d'autre à faire ici.
    if (!result.ok) {
      setErrors(describeCreationFailure(result.error));
      setPending(false);
    }
  };

  const error = (name: string) => errors.fields[name];
  const described = (name: string) => (error(name) ? `${uid}-${name}-error` : undefined);

  return (
    <SubDialog title="Créer un agent" onClose={onClose} closeBlocked={pending} width="56rem">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted">
          Il ou elle rejoindra « Mes agents » dans la boutique, prêt à être embauché.
        </p>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_16rem]">
          <div className="flex min-w-0 flex-col gap-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor={`${uid}-name`} className="mb-1 block text-sm font-bold">
                  Nom
                </label>
                <input
                  id={`${uid}-name`}
                  value={form.name}
                  maxLength={80}
                  aria-invalid={error("name") ? true : undefined}
                  aria-describedby={described("name")}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="Ex. : Margaux"
                  className={field}
                />
                <FieldError id={`${uid}-name-error`} message={error("name")} />
              </div>
              <div>
                <label htmlFor={`${uid}-job`} className="mb-1 block text-sm font-bold">
                  Métier
                </label>
                <input
                  id={`${uid}-job`}
                  value={form.jobTitle}
                  maxLength={80}
                  aria-invalid={error("jobTitle") ? true : undefined}
                  aria-describedby={described("jobTitle")}
                  onChange={(event) => setForm({ ...form, jobTitle: event.target.value })}
                  placeholder="Ex. : Rédactrice SEO"
                  className={field}
                />
                <FieldError id={`${uid}-jobTitle-error`} message={error("jobTitle")} />
              </div>
            </div>

            <div>
              <label htmlFor={`${uid}-instructions`} className="mb-1 block text-sm font-bold">
                Comment il ou elle travaille
              </label>
              <div
                role="group"
                aria-label="Partir d'un modèle"
                className="mb-2 flex flex-wrap items-center gap-2"
              >
                <span className="text-sm text-muted">Partir d&apos;un modèle :</span>
                {STARTER_TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => setForm(applyTemplate(form, template.id))}
                    className={`min-h-11 rounded-full border border-line-strong bg-surface2 px-4 text-sm font-bold hover:bg-line ${FOCUS_RING}`}
                  >
                    {template.label}
                  </button>
                ))}
              </div>
              <textarea
                id={`${uid}-instructions`}
                value={form.instructions}
                rows={4}
                aria-invalid={error("instructions") ? true : undefined}
                aria-describedby={[described("instructions"), `${uid}-instructions-help`]
                  .filter(Boolean)
                  .join(" ")}
                onChange={(event) => setForm({ ...form, instructions: event.target.value })}
                placeholder="Décrivez ses consignes : son style, ses habitudes, ce qu'il ou elle doit éviter."
                className={`${field} resize-y`}
              />
              <p id={`${uid}-instructions-help`} className="mt-1 text-xs text-muted">
                {AGENT_NAME_HINT}
              </p>
              <FieldError id={`${uid}-instructions-error`} message={error("instructions")} />
            </div>

            <fieldset
              aria-describedby={described("capabilities")}
              className="flex min-w-0 flex-col gap-2"
            >
              <legend className="mb-1 text-sm font-bold">
                Ce qu&apos;il ou elle fait, ou vous demandera avant de faire
              </legend>
              <p className="text-xs text-muted">{CAPABILITIES_HINT}</p>
              {CAPABILITY_CHOICES.map((choice) => (
                <label
                  key={choice.id}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line-strong bg-accent/10 p-3 has-[:checked]:border-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
                >
                  <input
                    type="checkbox"
                    checked={form.capabilities.includes(choice.id)}
                    onChange={() => setForm(toggleCapability(form, choice.id))}
                    className="mt-0.5 size-5 shrink-0 accent-accent"
                  />
                  <span className="flex flex-col">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      {choice.label}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${BADGE_STYLES[capabilityBadge(choice, form)]}`}
                      >
                        {capabilityBadge(choice, form)}
                      </span>
                    </span>
                    <span className="text-xs text-muted">{choice.hint}</span>
                  </span>
                </label>
              ))}
              <FieldError id={`${uid}-capabilities-error`} message={error("capabilities")} />
            </fieldset>

            <ModelChoiceGroup
              legend="Modèle Claude"
              value={form.model}
              recommended={null}
              availability={availability}
              onChange={(model) => setForm({ ...form, model })}
            />

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-bold">Couleur</legend>
              <ColorPalette value={form.color} onChange={(color) => setForm({ ...form, color })} />
              <FieldError id={`${uid}-color-error`} message={error("color")} />
            </fieldset>
          </div>

          <aside
            aria-label="Aperçu de sa carte dans la boutique"
            className="flex h-fit flex-col gap-3 rounded-xl bg-surface p-5 shadow-[0_0_0_1px_var(--color-line)] md:sticky md:top-0"
          >
            <span
              aria-hidden="true"
              className="flex size-[52px] items-center justify-center rounded-full text-xl font-bold text-night"
              style={{ background: preview.avatarBackground }}
            >
              {preview.initial}
            </span>
            <div className="min-w-0">
              <p className="mb-1 inline-block rounded-full bg-success/10 px-2 py-0.5 text-[11px] font-bold text-success">
                Créé par vous
              </p>
              <p className="text-[17px] font-bold break-words">{preview.name}</p>
              <p className="text-[13px] break-words text-muted">{preview.role}</p>
            </div>
            <CapabilityList sections={preview.permissions} />
            <p className="text-xs text-muted">Aperçu de sa carte dans la boutique</p>
          </aside>
        </div>

        {errors.general && (
          <p
            role="alert"
            className="rounded-xl bg-danger/10 px-3 py-2 text-sm font-medium text-danger"
          >
            {errors.general}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className={`min-h-11 rounded-xl border border-line-strong bg-surface2 px-4 text-sm font-bold enabled:hover:bg-line disabled:opacity-50 ${FOCUS_RING}`}
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={pending}
            className={`min-h-11 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent enabled:hover:bg-accent-hover disabled:opacity-50 ${FOCUS_RING}`}
          >
            {pending ? "Création…" : "Créer l'agent"}
          </button>
        </div>
      </form>
    </SubDialog>
  );
}
