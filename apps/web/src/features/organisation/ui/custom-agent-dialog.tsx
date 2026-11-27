"use client";

import { useId, useState, type FormEvent } from "react";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { SubDialog } from "@/shared/ui/sub-dialog";
import type { OrganisationApiFailure } from "../application/organisation-api";
import type { CustomProfileDraft } from "../domain/custom-profile";
import type { Result } from "../domain/result";
import { CapabilityList } from "./capability-list";
import { ColorPalette } from "./color-palette";
import {
  CAPABILITY_CHOICES,
  SPEED_CHOICES,
  STARTER_TEMPLATES,
  applyTemplate,
  describeCreationFailure,
  emptyForm,
  formToDraft,
  previewCard,
  toggleCapability,
  type CreationErrors,
} from "./custom-agent-form-view";

const field =
  "min-h-11 w-full rounded-xl border border-[#8E8EA0] bg-white px-3 py-2 text-sm text-[#1C1B22] aria-[invalid=true]:border-[#B91C1C] " +
  FOCUS_RING;

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-sm font-medium text-red-800">
      {message}
    </p>
  );
}

/**
 * Fenêtre « Créer un agent » : nom et métier, façon de travailler (avec des modèles de départ), ce
 * qu'il peut faire (Libre / Vous demande avant), rapidité et couleur, avec l'aperçu en direct de sa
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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setPending(true);
    const result = await onCreate(formToDraft(form));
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
        <p className="text-sm text-[#4B4A55]">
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
                <span className="text-sm text-[#5B5A66]">Partir d&apos;un modèle :</span>
                {STARTER_TEMPLATES.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => setForm(applyTemplate(form, template.id))}
                    className={`min-h-11 rounded-full border border-[#D4D4DE] bg-white px-4 text-sm font-bold hover:bg-zinc-100 ${FOCUS_RING}`}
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
                aria-describedby={described("instructions")}
                onChange={(event) => setForm({ ...form, instructions: event.target.value })}
                placeholder="Décrivez ses consignes : son style, ses habitudes, ce qu'il ou elle doit éviter."
                className={`${field} resize-y`}
              />
              <FieldError id={`${uid}-instructions-error`} message={error("instructions")} />
            </div>

            <fieldset
              aria-describedby={described("capabilities")}
              className="flex min-w-0 flex-col gap-2"
            >
              <legend className="mb-1 text-sm font-bold">
                Ce qu&apos;il ou elle fait, ou vous demandera avant de faire
              </legend>
              <p className="text-xs text-[#5B5A66]">
                Pour toute autre action, il ou elle vous demandera toujours votre accord.
              </p>
              {CAPABILITY_CHOICES.map((choice) => (
                <label
                  key={choice.id}
                  className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-[#D4D4DE] bg-[#F8F8FD] p-3 has-[:checked]:border-[#818CF8] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#4F46E5]"
                >
                  <input
                    type="checkbox"
                    checked={form.capabilities.includes(choice.id)}
                    onChange={() => setForm(toggleCapability(form, choice.id))}
                    className="mt-0.5 size-5 shrink-0 accent-[#4F46E5]"
                  />
                  <span className="flex flex-col">
                    <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                      {choice.label}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          choice.badge === "Libre"
                            ? "bg-[#DCFCE7] text-[#166534]"
                            : "bg-[#FEF3C7] text-[#78350F]"
                        }`}
                      >
                        {choice.badge}
                      </span>
                    </span>
                    <span className="text-xs text-[#5B5A66]">{choice.hint}</span>
                  </span>
                </label>
              ))}
              <FieldError id={`${uid}-capabilities-error`} message={error("capabilities")} />
            </fieldset>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-bold">Rapidité</legend>
              <div className="flex flex-wrap gap-2">
                {SPEED_CHOICES.map((choice) => (
                  <label
                    key={choice.id}
                    className="relative flex min-h-11 cursor-pointer items-center rounded-full border border-[#D4D4DE] bg-white px-4 text-sm font-bold has-[:checked]:border-[#4F46E5] has-[:checked]:bg-[#EEF2FF] has-[:checked]:text-[#3730A3] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#4F46E5]"
                  >
                    <input
                      type="radio"
                      name={`${uid}-speed`}
                      value={choice.id}
                      checked={form.speed === choice.id}
                      onChange={() => setForm({ ...form, speed: choice.id })}
                      className="sr-only"
                    />
                    {choice.label}
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-bold">Couleur</legend>
              <ColorPalette value={form.color} onChange={(color) => setForm({ ...form, color })} />
              <FieldError id={`${uid}-color-error`} message={error("color")} />
            </fieldset>
          </div>

          <aside
            aria-label="Aperçu de sa carte dans la boutique"
            className="flex h-fit flex-col gap-3 rounded-[22px] bg-white p-5 shadow-[0_0_0_1px_#E4E4EB] md:sticky md:top-0"
          >
            <span
              aria-hidden="true"
              className="flex size-[52px] items-center justify-center rounded-full text-xl font-bold text-[#1C1B22]"
              style={{ background: preview.avatarBackground }}
            >
              {preview.initial}
            </span>
            <div className="min-w-0">
              <p className="mb-1 inline-block rounded-full bg-[#CCFBF1] px-2 py-0.5 text-[11px] font-bold text-[#115E59]">
                Créé par vous
              </p>
              <p className="text-[17px] font-bold break-words">{preview.name}</p>
              <p className="text-[13px] break-words text-[#5B5A66]">{preview.jobTitle}</p>
            </div>
            <CapabilityList sections={preview.permissions} />
            <p className="text-xs text-[#5B5A66]">Aperçu de sa carte dans la boutique</p>
          </aside>
        </div>

        {errors.general && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-800"
          >
            {errors.general}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className={`min-h-11 rounded-xl border border-[#D4D4DE] bg-white px-4 text-sm font-extrabold enabled:hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={pending}
            className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 text-sm font-extrabold text-white enabled:hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
          >
            {pending ? "Création…" : "Créer l'agent"}
          </button>
        </div>
      </form>
    </SubDialog>
  );
}
