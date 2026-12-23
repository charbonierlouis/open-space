"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { BUTTON } from "@/shared/ui/button";
import { CARD, FIELD } from "@/shared/ui/surface";
import type { Office } from "../domain/office";
import {
  MAX_OFFICE_GUIDELINES,
  OFFICE_GUIDELINE_LIMIT_MESSAGE,
  type OfficeGuideline,
} from "../domain/office-guideline";
import {
  CHANGED_GUIDELINE_MESSAGE,
  describeGuidelineFailure,
  GUIDELINE_ADDED_MESSAGE,
  GUIDELINE_REMOVED_MESSAGE,
  GUIDELINE_REVISED_MESSAGE,
  guidelineCounter,
  guidelineDraftDirty,
  guidelineEscape,
  guidelineFormError,
  guidelinesCountLine,
  neighborGuideline,
  ORPHANED_GUIDELINE_MESSAGE,
  reconcileGuidelineMode,
  UNSAVED_GUIDELINE_MESSAGE,
  type GuidelineMode,
} from "./office-guidelines-view";
import { useOrganisation } from "./organisation-provider";

const LIST: GuidelineMode = { kind: "list" };

/**
 * Vue « Consignes » d'un bureau, dans la fenêtre « Mes bureaux » (#445) : liste numérotée, ajout,
 * modification et suppression confirmée, une action à la fois. Les contrôles ne sont jamais
 * désactivés pendant un envoi (`aria-disabled`, `readOnly`) : le focus reste en place.
 */
export function OfficeGuidelinesPanel({
  office,
  onBack,
  onBusyChange,
  onDirtyChange,
  closeAttempt,
}: {
  office: Office;
  onBack: () => void;
  /** Un envoi est en cours : la fenêtre ne doit pas se fermer avant son résultat. */
  onBusyChange: (busy: boolean) => void;
  /** Une saisie n'est pas enregistrée : la fermeture de la fenêtre est à retenir. */
  onDirtyChange: (dirty: boolean) => void;
  /** Compteur des fermetures retenues : chacune affiche l'avertissement. */
  closeAttempt: number;
}) {
  const uid = useId();
  const { addOfficeGuideline, reviseOfficeGuideline, removeOfficeGuideline } = useOrganisation();
  const [mode, setMode] = useState<GuidelineMode>(LIST);
  const [draft, setDraft] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [success, setSuccess] = useState("");
  // Tentatives de départ retenues : chacune ramène l'avertissement à l'écran.
  const [warnings, setWarnings] = useState(0);
  const [orphaned, setOrphaned] = useState(false);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  // Consignes visées disparues : le contrôle focalisé a pu être retiré avec elles.
  const [vanishings, setVanishings] = useState(0);
  const [seenAttempt, setSeenAttempt] = useState(closeAttempt);
  const section = useRef<HTMLElement>(null);
  const sending = useRef(false);
  const actions = useRef<HTMLDivElement>(null);
  // Élément (`data-focus`) à focaliser après le prochain rendu.
  const focusNext = useRef<string | null>(null);

  const { guidelines } = office;
  // Consigne supprimée ou modifiée ailleurs (ajustement pendant le rendu, hors envoi : le sien la
  // change aussi).
  if (!pending) {
    const reconciled = reconcileGuidelineMode(mode, guidelines, draft);
    if (reconciled.mode !== mode) {
      setMode(reconciled.mode);
      if (reconciled.orphaned) setOrphaned(true);
      setChangedElsewhere(reconciled.changed);
      if (reconciled.mode.kind !== mode.kind) setVanishings((count) => count + 1);
    }
  }
  if (seenAttempt !== closeAttempt) {
    setSeenAttempt(closeAttempt);
    setWarnings((count) => count + 1);
  }

  const dirty = guidelineDraftDirty(mode, draft);
  // Effets synchrones : un Échap qui suit de près doit trouver la fenêtre à jour.
  useLayoutEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  useLayoutEffect(() => {
    onBusyChange(pending);
    return () => {
      if (pending) onBusyChange(false);
    };
  }, [pending, onBusyChange]);

  useEffect(() => {
    section.current?.focus();
  }, []);
  useEffect(() => {
    if (warnings > 0) actions.current?.scrollIntoView({ block: "nearest" });
  }, [warnings]);
  useEffect(() => {
    if (vanishings === 0 || section.current?.contains(document.activeElement)) return;
    section.current
      ?.querySelector<HTMLElement>('[data-focus="field"], [data-focus="add"]')
      ?.focus();
  }, [vanishings]);
  useEffect(() => {
    if (focusNext.current === null) return;
    const target = section.current?.querySelector<HTMLElement>(
      `[data-focus="${focusNext.current}"]`,
    );
    if (!target) return;
    focusNext.current = null;
    target.focus();
  });

  const open = (next: GuidelineMode, text: string, focus: string) => {
    setMode(next);
    setDraft(text);
    setAttempted(false);
    setFailure(null);
    setSuccess("");
    setWarnings(0);
    setOrphaned(false);
    setChangedElsewhere(false);
    focusNext.current = focus;
  };

  /** Ferme la saisie ou la confirmation : le focus revient au bouton qui l'avait ouverte. */
  const cancel = () => {
    if (pending) return;
    open(
      LIST,
      "",
      mode.kind === "edit" || mode.kind === "remove" ? `${mode.kind}-${mode.id}` : "add",
    );
  };

  const send = async (request: () => ReturnType<typeof addOfficeGuideline>) => {
    if (sending.current) return null;
    sending.current = true;
    setPending(true);
    setFailure(null);
    setSuccess("");
    setWarnings(0);
    const result = await request();
    sending.current = false;
    setPending(false);
    return result;
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (mode.kind !== "add" && mode.kind !== "edit") return;
    setAttempted(true);
    if (guidelineFormError(draft, true) !== null) {
      focusNext.current = "field";
      return;
    }
    const result = await send(() =>
      mode.kind === "add"
        ? addOfficeGuideline(office.id, draft)
        : reviseOfficeGuideline(office.id, mode.id, draft),
    );
    if (!result) return;
    if (!result.ok) {
      setFailure(describeGuidelineFailure(result.error, "save"));
      focusNext.current = "field";
      return;
    }
    open(LIST, "", mode.kind === "add" ? "add" : `edit-${mode.id}`);
    setSuccess(mode.kind === "add" ? GUIDELINE_ADDED_MESSAGE : GUIDELINE_REVISED_MESSAGE);
  };

  const remove = async (id: string) => {
    const neighbor = neighborGuideline(
      guidelines.map((guideline) => guideline.id),
      id,
    );
    const result = await send(() => removeOfficeGuideline(office.id, id));
    if (!result) return;
    if (!result.ok) {
      setFailure(describeGuidelineFailure(result.error, "remove"));
      return;
    }
    open(LIST, "", neighbor === null ? "add" : `edit-${neighbor}`);
    setSuccess(GUIDELINE_REMOVED_MESSAGE);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape") return;
    const decision = guidelineEscape(mode, draft);
    if (decision === "window" && !pending) return;
    event.preventDefault();
    event.stopPropagation();
    if (pending) return;
    if (decision === "keep") setWarnings((count) => count + 1);
    else cancel();
  };

  const back = () => {
    if (pending) return;
    if (dirty) setWarnings((count) => count + 1);
    else onBack();
  };

  const editing = mode.kind === "add" || mode.kind === "edit";
  const full = guidelines.length >= MAX_OFFICE_GUIDELINES;
  const counter = guidelineCounter(draft);
  const error = guidelineFormError(draft, attempted) ?? failure;
  const number = (id: string) => guidelines.findIndex((guideline) => guideline.id === id) + 1;

  const form = (
    <form onSubmit={(event) => void save(event)} noValidate className="flex flex-col gap-2">
      <label htmlFor={`${uid}-text`} className="text-sm font-bold">
        {mode.kind === "edit" ? `Modifier la consigne ${number(mode.id)}` : "Nouvelle consigne"}
      </label>
      {orphaned && (
        <p role="alert" className="text-sm font-medium text-warning">
          {ORPHANED_GUIDELINE_MESSAGE}
        </p>
      )}
      {changedElsewhere && (
        <p role="alert" className="text-sm font-medium text-warning">
          {CHANGED_GUIDELINE_MESSAGE}
        </p>
      )}
      <textarea
        id={`${uid}-text`}
        data-focus="field"
        rows={5}
        value={draft}
        readOnly={pending}
        onChange={(event) => {
          setDraft(event.target.value);
          setFailure(null);
          setWarnings(0);
        }}
        placeholder="Ex. : Développement en TDD et DDD obligatoire"
        aria-invalid={error !== null || counter.over ? true : undefined}
        aria-describedby={[`${uid}-count`, error ? `${uid}-error` : null].filter(Boolean).join(" ")}
        className={FIELD}
      />
      <p id={`${uid}-count`} className={`text-xs ${counter.over ? "text-danger" : "text-muted"}`}>
        {counter.text}
      </p>
      {error && (
        <div className="flex gap-2 rounded-xl border border-danger bg-surface2 px-3 py-2 text-sm font-medium text-danger">
          <span aria-hidden="true">⚠</span>
          <p id={`${uid}-error`} role="alert" className="min-w-0">
            {error}
          </p>
        </div>
      )}
      {mode.kind === "add" && full && (
        <p className="text-sm font-medium text-warning">{OFFICE_GUIDELINE_LIMIT_MESSAGE}</p>
      )}
      <div ref={actions} className="flex flex-col gap-2">
        <p role="status" className={warnings ? "text-sm font-medium text-warning" : "sr-only"}>
          {warnings ? UNSAVED_GUIDELINE_MESSAGE : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" aria-disabled={pending} className={BUTTON.primary}>
            {pending ? "Enregistrement…" : "Enregistrer"}
          </button>
          <button
            type="button"
            onClick={cancel}
            aria-disabled={pending}
            className={BUTTON.secondary}
          >
            Annuler
          </button>
        </div>
      </div>
    </form>
  );

  const card = (guideline: OfficeGuideline, position: number) => {
    if (mode.kind === "edit" && mode.id === guideline.id) return form;
    const confirming = mode.kind === "remove" && mode.id === guideline.id;
    return (
      <div className={`${CARD} flex flex-col gap-2`}>
        <p className="text-sm wrap-anywhere whitespace-pre-wrap">
          {position}. {guideline.text}
        </p>
        {confirming ? (
          <div
            role="group"
            aria-label={`Suppression de la consigne ${position}`}
            className="flex flex-col gap-2"
          >
            <p id={`${uid}-confirm`} className="text-sm font-medium text-warning">
              Supprimer cette consigne ? Elle ne s&apos;appliquera plus aux prochains lancements.
            </p>
            {failure && (
              <p role="alert" className="text-sm font-medium text-danger">
                {failure}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-label={`Supprimer la consigne ${position}`}
                aria-describedby={`${uid}-confirm`}
                aria-disabled={pending}
                onClick={() => void remove(guideline.id)}
                className={BUTTON.danger}
              >
                {pending ? "Suppression…" : "Supprimer la consigne"}
              </button>
              <button
                type="button"
                data-focus="confirm-cancel"
                aria-disabled={pending}
                onClick={cancel}
                className={BUTTON.secondary}
              >
                Annuler
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-focus={`edit-${guideline.id}`}
              aria-label={`Modifier la consigne ${position}`}
              disabled={editing || pending}
              onClick={() =>
                open(
                  { kind: "edit", id: guideline.id, original: guideline.text },
                  guideline.text,
                  "field",
                )
              }
              className={BUTTON.secondary}
            >
              Modifier
            </button>
            <button
              type="button"
              data-focus={`remove-${guideline.id}`}
              aria-label={`Supprimer la consigne ${position}`}
              disabled={editing || pending}
              onClick={() => open({ kind: "remove", id: guideline.id }, "", "confirm-cancel")}
              className={BUTTON.discrete}
            >
              Supprimer
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={`Consignes du bureau « ${office.name} »`}
      onKeyDown={onKeyDown}
      className="flex min-w-0 flex-col gap-3 text-left outline-none"
    >
      <button
        type="button"
        onClick={back}
        aria-disabled={pending}
        className={`${BUTTON.discrete} -ml-4 self-start`}
      >
        ← Mes bureaux
      </button>
      <p className="text-sm text-muted">
        Tous les agents de ce bureau reçoivent ces consignes à chaque tâche. Elles passent avant la
        description de la tâche et leurs consignes personnelles. Elles ne changent ni leurs droits
        ni leurs outils.
      </p>
      <p className="text-sm text-muted">
        Une tâche en cours garde les anciennes consignes. Les changements s&apos;appliquent au
        prochain lancement.
      </p>
      <p role="status" className={success ? "text-sm font-medium text-success" : "sr-only"}>
        {success}
      </p>
      {failure && mode.kind === "list" && (
        <p role="alert" className="text-sm font-medium text-danger">
          {failure}
        </p>
      )}

      {guidelines.length === 0 ? (
        !editing && (
          <div className={`${CARD} flex flex-col gap-1`}>
            <p className="text-sm font-bold">Aucune consigne pour ce bureau</p>
            <p className="text-sm text-muted">
              Écrivez une règle une seule fois, par exemple « Développement en TDD et DDD
              obligatoire ». Inutile de la répéter à chaque agent ou à chaque tâche.
            </p>
          </div>
        )
      ) : (
        <>
          <p className="text-xs text-muted">{guidelinesCountLine(guidelines.length)}</p>
          <ol className="flex flex-col gap-3">
            {guidelines.map((guideline, index) => (
              <li key={guideline.id} className="min-w-0">
                {card(guideline, index + 1)}
              </li>
            ))}
          </ol>
        </>
      )}

      {mode.kind === "add" ? (
        form
      ) : (
        <>
          {full && (
            <p id={`${uid}-limit`} className="text-sm font-medium text-warning">
              {OFFICE_GUIDELINE_LIMIT_MESSAGE}
            </p>
          )}
          <button
            type="button"
            data-focus="add"
            disabled={mode.kind === "edit" || pending}
            aria-disabled={full}
            aria-describedby={full ? `${uid}-limit` : undefined}
            onClick={() => {
              if (!full) open({ kind: "add" }, "", "field");
            }}
            className={`${BUTTON.primary} self-start max-sm:w-full`}
          >
            Ajouter une consigne
          </button>
        </>
      )}
    </section>
  );
}
