"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { RECRUITMENT_CATALOGUE } from "../domain/recruitment-catalogue";
import { useOrganisation } from "./organisation-provider";
import {
  APPROVAL_LEGEND,
  agencyAvailability,
  attemptHire,
  defaultOfficeChoice,
  describeHireFailure,
  hireErrorPlacement,
  hireSuccessMessage,
  isRecruitDisabled,
  panelHireError,
  officeChoices,
  profileCard,
  type HireError,
} from "./recruitment-view";

const btn =
  "rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] disabled:cursor-not-allowed disabled:opacity-50";
const outline = `${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800`;
const primary = `${btn} bg-[#4F46E5] text-white hover:bg-[#4338CA]`;
const CARDS = RECRUITMENT_CATALOGUE.map(profileCard);

/**
 * Agence de recrutement : cartes de CV des profils du catalogue ; « Recruter » propose les bureaux
 * avec leurs postes libres (bureaux pleins désactivés), puis confirme. Désactivée tant que les
 * bureaux ne sont pas chargés (indisponible : message, sans erreur bloquante). `alwaysOpen` : les
 * cartes sont affichées d'emblée, sans bouton de dépli (fenêtre « Boutique »).
 */
export function RecruitmentAgency({ alwaysOpen = false }: { alwaysOpen?: boolean }) {
  const { status, offices, agentsByOffice, focusedOffice, hireAgent } = useOrganisation();
  const uid = useId();
  const [open, setOpen] = useState(alwaysOpen);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // Profil dont le recrutement est en cours, et échec rattaché au profil soumis (jamais à la carte ouverte).
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<HireError | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const successRef = useRef<HTMLParagraphElement>(null);

  const availability = agencyAvailability(status);
  const shown = open && availability.enabled;
  const placement = hireErrorPlacement(error, { shown, choosing });
  const panelError =
    placement === "panel" && error
      ? panelHireError(CARDS.find((card) => card.id === error.profileId)?.name ?? "", error.message)
      : null;
  const choices = officeChoices(offices, agentsByOffice);
  // Le choix de l'utilisateur, tant qu'il a de la place ; sinon la présélection (bureau ciblé…).
  const selected =
    choices.find((choice) => choice.id === picked && !choice.full)?.id ??
    defaultOfficeChoice(choices, focusedOffice?.id ?? null);

  const startChoosing = (profileId: string) => {
    setChoosing(choosing === profileId ? null : profileId);
    setPicked(null);
    setError(null);
    setSuccess(null);
  };

  // Échap ferme le formulaire et rend le focus au bouton « Recruter » de la carte.
  const closeForm = (profileId: string) => {
    flushSync(() => setChoosing(null));
    document.getElementById(`${uid}-${profileId}-recruit`)?.focus();
  };

  const confirm = async (event: FormEvent, profileId: string) => {
    event.preventDefault();
    if (selected === null) return;
    setPendingId(profileId);
    setError(null);
    setSuccess(null);
    // Jamais bloqué : un rejet devient « indisponible » ; `pending` revient toujours à false.
    const result = await attemptHire(() => hireAgent(profileId, selected));
    if (result.ok) {
      const officeName = offices.find((office) => office.id === selected)?.name ?? "";
      // Le formulaire disparaît : le focus passe au message de succès.
      flushSync(() => {
        setPendingId(null);
        setChoosing(null);
        setSuccess(hireSuccessMessage(result.value.name, officeName));
      });
      successRef.current?.focus();
      return;
    }
    flushSync(() => {
      setPendingId(null);
      setError({ profileId, message: describeHireFailure(result.error) });
    });
    // Formulaire encore visible : focus sur l'erreur ; sinon la zone d'alerte du panneau l'annonce.
    errorRef.current?.focus();
  };

  return (
    <section aria-label="Agence de recrutement" className="flex flex-col gap-2">
      {!alwaysOpen && (
        <button
          type="button"
          aria-expanded={shown}
          aria-controls={`${uid}-list`}
          aria-describedby={availability.message ? `${uid}-unavailable` : undefined}
          disabled={!availability.enabled}
          onClick={() => setOpen((current) => !current)}
          className={`${outline} self-start`}
        >
          {shown ? "Fermer l'agence de recrutement" : "Agence de recrutement"}
        </button>
      )}
      {availability.message && (
        <p
          id={`${uid}-unavailable`}
          role="status"
          className="text-xs text-amber-800 dark:text-amber-300"
        >
          {availability.message}
        </p>
      )}
      <p
        ref={successRef}
        tabIndex={-1}
        role="status"
        className={success ? "text-sm text-green-800 dark:text-green-400" : "sr-only"}
      >
        {success}
      </p>

      <p role="alert" className={panelError ? "text-sm text-red-700 dark:text-red-400" : "sr-only"}>
        {panelError}
      </p>

      <div id={`${uid}-list`} hidden={!shown}>
        {shown && (
          <>
            <p className="mb-2 text-xs text-zinc-600 dark:text-zinc-400">{APPROVAL_LEGEND}</p>
            <ul className="flex flex-col gap-2">
              {CARDS.map((card) => {
                const isChoosing = choosing === card.id;
                const pending = pendingId === card.id;
                return (
                  <li
                    key={card.id}
                    className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                  >
                    <article
                      aria-labelledby={`${uid}-${card.id}-name`}
                      className="flex flex-col gap-2"
                    >
                      <header className="flex items-center gap-2">
                        <span
                          aria-hidden="true"
                          className="size-4 shrink-0 rounded-full border border-black/20"
                          style={{ backgroundColor: card.color }}
                        />
                        <h3 id={`${uid}-${card.id}-name`} className="text-sm font-semibold">
                          {card.name}
                          <span className="ml-1 font-normal text-zinc-600 dark:text-zinc-400">
                            · {card.role}
                          </span>
                        </h3>
                      </header>
                      <p className="text-xs text-zinc-700 dark:text-zinc-300">{card.description}</p>
                      <ul aria-label="Outils" className="flex flex-wrap gap-1">
                        {card.tools.map((tool) => (
                          <li
                            key={tool.name}
                            className={`rounded border px-1.5 py-0.5 font-mono text-xs ${
                              tool.onApproval
                                ? "border-dashed border-amber-600 text-amber-900 dark:border-amber-500 dark:text-amber-300"
                                : "border-zinc-300 text-zinc-700 dark:border-zinc-700 dark:text-zinc-300"
                            }`}
                          >
                            {tool.name}
                            {tool.onApproval && <span className="sr-only"> (sur approbation)</span>}
                          </li>
                        ))}
                      </ul>
                      {card.bashNote && (
                        <p className="text-xs text-amber-900 dark:text-amber-300">
                          {card.bashNote}
                        </p>
                      )}
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        Modèle : {card.model}
                      </p>
                      <button
                        type="button"
                        id={`${uid}-${card.id}-recruit`}
                        aria-expanded={isChoosing}
                        aria-controls={`${uid}-${card.id}-form`}
                        aria-label={`Recruter ${card.name}, ${card.role}`}
                        disabled={isRecruitDisabled(pendingId, card.id)}
                        onClick={() => startChoosing(card.id)}
                        className={`${outline} self-start`}
                      >
                        Recruter
                      </button>
                      <div id={`${uid}-${card.id}-form`} hidden={!isChoosing}>
                        {isChoosing && (
                          <form
                            onSubmit={(event) => void confirm(event, card.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape" && !pending) {
                                // Sans preventDefault, le <dialog> parent se fermerait aussi (événement `cancel`).
                                event.preventDefault();
                                event.stopPropagation();
                                closeForm(card.id);
                              }
                            }}
                            aria-label={`Recruter ${card.name}`}
                          >
                            <fieldset
                              disabled={pending}
                              className="flex min-w-0 flex-col gap-2 border-0 p-0"
                            >
                              {selected !== null && (
                                <>
                                  <label htmlFor={`${uid}-office`} className="text-xs font-medium">
                                    Bureau
                                  </label>
                                  <select
                                    id={`${uid}-office`}
                                    value={selected ?? ""}
                                    onChange={(event) => setPicked(event.target.value)}
                                    className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                                  >
                                    {choices.map((choice) => (
                                      <option
                                        key={choice.id}
                                        value={choice.id}
                                        disabled={choice.full}
                                      >
                                        {choice.label}
                                      </option>
                                    ))}
                                  </select>
                                </>
                              )}
                              {selected === null && (
                                <p className="text-xs text-amber-800 dark:text-amber-300">
                                  Aucun bureau n&apos;a de poste libre : créez un bureau ou
                                  augmentez ses postes.
                                </p>
                              )}
                              <p
                                ref={errorRef}
                                tabIndex={-1}
                                role="alert"
                                className={
                                  placement === "form" && error
                                    ? "text-sm text-red-700 dark:text-red-400"
                                    : "sr-only"
                                }
                              >
                                {placement === "form" ? error?.message : null}
                              </p>
                              <div className="flex gap-2">
                                <button
                                  type="submit"
                                  disabled={selected === null}
                                  className={primary}
                                >
                                  {pending ? "Recrutement…" : "Confirmer le recrutement"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => closeForm(card.id)}
                                  className={outline}
                                >
                                  Annuler
                                </button>
                              </div>
                            </fieldset>
                          </form>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
