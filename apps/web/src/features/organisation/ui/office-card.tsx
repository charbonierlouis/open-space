"use client";

import { BUTTON } from "@/shared/ui/button";
import { CARD, FIELD } from "@/shared/ui/surface";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { FolderIcon } from "@/shared/ui/icons";
import { MAX_NAME_LENGTH } from "../domain/entity";
import type { Ambiance } from "../domain/ambiance";
import type { OfficeChanges } from "../domain/office";
import type { Result } from "../domain/result";
import type { ChangeOfficeFailure } from "../application/change-office-from-browser";
import { AmbiancePicker } from "./ambiance-picker";
import type { ProjectCatalogue } from "../application/project-catalogue";
import { CHOOSE_PROJECT_LABEL, chooseProjectView, type OfficeCardView } from "./office-cards-view";
import { describeActionFailure, routeActionFailure } from "./office-errors-view";
import { guidelinesButton, guidelinesRemovalNotice } from "./office-guidelines-view";
import { ambianceLabel } from "./office-options-view";
import { OfficePreview } from "./office-preview";
import { OfficeToolsPanel } from "./office-tools-panel";
import { ProjectField } from "./project-field";

type Mode = "rename" | "ambiance" | "tools" | "close" | "project";

const quiet = BUTTON.secondary;

/**
 * Carte d'un bureau (« Mes bureaux ») : aperçu, nom, projet, avatars, « N / M postes · Ambiance »,
 * « Y aller », renommer, changer d'ambiance, outils et fermer (si vide). Ces actions ouvrent un
 * panneau dans la carte ; leur refus (API) est affiché dans la carte, en français clair.
 */
export function OfficeCard({
  card,
  occupantColors,
  onGoTo,
  onOpenGuidelines,
  onUpdate,
  onClose,
  closeNotice = null,
  onClosed,
  onVanished,
  onActionFailed,
  onBusyChange,
  projectCatalogue = null,
  linked = false,
}: {
  card: OfficeCardView;
  /** Projets de l'ordinateur relié, pour « Choisir un projet » (#138). */
  projectCatalogue?: ProjectCatalogue | null;
  /** L'ordinateur est relié : sinon choisir un dossier est expliqué mais impossible. */
  linked?: boolean;
  occupantColors: readonly string[];
  onGoTo: () => void;
  /** Ouvre la vue « Consignes » du bureau (#445). */
  onOpenGuidelines: () => void;
  onUpdate: (changes: OfficeChanges) => Promise<Result<unknown, ChangeOfficeFailure>>;
  onClose: () => Promise<Result<void, ChangeOfficeFailure>>;
  /** Le bureau est fermé : la carte disparaît, l'appelant rend le focus. */
  /** Routines supprimées avec le bureau (#122), à signaler avant de fermer. */
  closeNotice?: string | null;
  onClosed: () => void;
  /** La carte a disparu pendant une action (bureau supprimé par relecture) : l'appelant rend le focus. */
  onVanished: () => void;
  /**
   * Échec d'une action dont la carte a disparu (bureau fermé dans un autre onglet, retiré par la relecture) :
   * le message est affiché par la fenêtre, qui survit à la carte. `null` : l'action suivante efface le message.
   */
  onActionFailed: (message: string | null) => void;
  /** Un enregistrement est en cours (la fenêtre ne doit pas se fermer avant son résultat). */
  onBusyChange: (busy: boolean) => void;
}) {
  const uid = useId();
  const [mode, setMode] = useState<Mode | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(card.name);
  const [ambiance, setAmbiance] = useState<Ambiance>(card.ambiance);
  const [project, setProject] = useState("");
  const chooseProject = chooseProjectView({ linked });
  const guidelines = guidelinesButton(card.name, card.guidelineCount);
  const guidelinesNotice = guidelinesRemovalNotice(card.guidelineCount);
  const cardRef = useRef<HTMLElement>(null);
  // Bouton qui a ouvert le panneau : il reprend le focus à sa fermeture.
  const opener = useRef<HTMLButtonElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  // Enregistrement en cours : signalé à la fenêtre (fermeture bloquée) ; démontée en plein envoi, la
  // carte annonce la fin.
  const busyChange = useRef(onBusyChange);
  useEffect(() => {
    busyChange.current = onBusyChange;
  });
  useEffect(() => {
    busyChange.current(pending);
    return () => {
      if (pending) busyChange.current(false);
    };
  }, [pending]);

  // Panneau ouvert : le focus entre sur son premier contrôle. Pendant l'envoi les contrôles sont
  // désactivés (le navigateur perd alors le focus) : il y revient quand l'action est terminée.
  useEffect(() => {
    if (mode === null || pending) return;
    const current = panel.current;
    if (!current || current.contains(document.activeElement)) return;
    current.querySelector<HTMLElement>("input:checked, input, select, button")?.focus();
    current.scrollIntoView({ block: "nearest" });
  }, [mode, pending]);

  const openMode = (next: Mode, trigger: HTMLButtonElement) => {
    opener.current = trigger;
    setError(null);
    setNotice(null);
    setName(card.name);
    setAmbiance(card.ambiance);
    setProject("");
    setMode(next);
  };

  const restoreFocus = () => {
    const target = opener.current?.isConnected
      ? opener.current
      : cardRef.current?.querySelector<HTMLButtonElement>("button");
    target?.focus();
  };

  const leaveMode = () => {
    setMode(null);
    setError(null);
    restoreFocus();
  };

  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || pending) return;
    event.preventDefault();
    event.stopPropagation();
    leaveMode();
  };

  /**
   * Échec d'une action : dans la carte si elle existe encore ; sinon (la relecture a retiré le bureau) dans
   * la fenêtre, avec le focus rendu par l'appelant.
   */
  const fail = (message: string) => {
    const route = routeActionFailure({ cardMounted: cardRef.current !== null, message });
    if (route.inCard !== null) setError(route.inCard);
    if (route.inWindow !== null) onActionFailed(route.inWindow);
    if (route.vanished) onVanished();
  };

  const apply = async (changes: OfficeChanges, done: string) => {
    onActionFailed(null);
    setPending(true);
    setError(null);
    const result = await onUpdate(changes);
    // Rendu tout de suite : les boutons sont réactivés (désactivés pendant l'envoi) avant de
    // recevoir le focus, que le navigateur a perdu avec les contrôles désactivés.
    flushSync(() => {
      setPending(false);
      if (result.ok) {
        setNotice(done);
        setMode(null);
      }
    });
    if (!result.ok) {
      fail(describeActionFailure(result.error));
      return;
    }
    // Carte disparue entre-temps (bureau supprimé par la relecture) : le focus va à « Ouvrir un bureau ».
    if (cardRef.current) restoreFocus();
    else onVanished();
  };

  const rename = (event: FormEvent) => {
    event.preventDefault();
    void apply({ name }, "Bureau renommé.");
  };

  const saveProject = (event: FormEvent) => {
    event.preventDefault();
    void apply({ workingDirectory: project }, "Projet choisi.");
  };

  const close = async () => {
    onActionFailed(null);
    setPending(true);
    setError(null);
    const result = await onClose();
    if (result.ok) {
      onClosed();
      return;
    }
    flushSync(() => setPending(false));
    fail(describeActionFailure(result.error));
  };

  return (
    <article
      ref={cardRef}
      aria-labelledby={`${uid}-title`}
      className={`${CARD} flex h-full flex-col`}
    >
      <div className="h-[132px] overflow-hidden rounded-xl bg-night">
        <OfficePreview
          seats={card.seats}
          occupantColors={occupantColors}
          ambiance={card.ambiance}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 px-1 pt-3">
        <h3 id={`${uid}-title`} className="truncate text-lg font-bold">
          {card.name}
        </h3>
        {card.project !== "" ? (
          <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
            <FolderIcon className="size-4 shrink-0" />
            <span className="min-w-0 truncate">
              Projet : <span className="font-mono">{card.projectLine}</span>
            </span>
          </p>
        ) : (
          card.projectLine !== null && <p className="text-sm text-muted">{card.projectLine}</p>
        )}
        {card.needsProject && (
          <div className="flex flex-col items-start gap-1">
            <p className="text-sm font-semibold text-warning">Aucun projet pour l&apos;instant</p>
            <button
              type="button"
              onClick={(event) => openMode("project", event.currentTarget)}
              aria-label={`${CHOOSE_PROJECT_LABEL} : ${card.name}`}
              className={BUTTON.secondary}
            >
              {CHOOSE_PROJECT_LABEL}
            </button>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          {card.avatars.length > 0 ? (
            <ul aria-label="Équipe" className="flex -space-x-2">
              {card.avatars.map((avatar) => (
                <li
                  key={avatar.id}
                  title={avatar.name}
                  className="flex size-8 items-center justify-center rounded-full border-2 border-surface text-xs font-bold text-night"
                  style={{ background: avatar.background }}
                >
                  <span aria-hidden="true">{avatar.initial}</span>
                  <span className="sr-only">{avatar.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-sm text-muted">Aucun agent</span>
          )}
          <span className="text-right text-sm text-muted">
            {card.seatsLabel !== null && <>{card.seatsLabel} · </>}
            Ambiance {ambianceLabel(card.ambiance)}
          </span>
        </div>
        {notice && (
          <p role="status" className="text-sm font-medium text-success">
            {notice}
          </p>
        )}
        {error && mode === null && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
        {card.badge !== null && (
          <p className="self-start rounded-full bg-warning/10 px-3 py-1.5 text-xs font-bold text-warning">
            {card.badge}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          <button
            type="button"
            onClick={onGoTo}
            className={BUTTON.primary}
            aria-label={`Y aller : ${card.name}`}
          >
            Y aller
          </button>
          {card.editable && (
            <>
              <button
                type="button"
                aria-label={`Renommer : ${card.name}`}
                disabled={pending}
                onClick={(event) => openMode("rename", event.currentTarget)}
                className={BUTTON.secondary}
              >
                Renommer
              </button>
              <button
                type="button"
                aria-label={`Ambiance : ${card.name}`}
                disabled={pending}
                onClick={(event) => openMode("ambiance", event.currentTarget)}
                className={BUTTON.secondary}
              >
                Ambiance
              </button>
              <button
                type="button"
                aria-label={`Outils : ${card.name}`}
                disabled={pending}
                onClick={(event) => openMode("tools", event.currentTarget)}
                className={BUTTON.secondary}
              >
                Outils
              </button>
              <button
                type="button"
                data-guidelines={card.id}
                aria-label={guidelines.accessibleName}
                disabled={pending}
                onClick={onOpenGuidelines}
                className={BUTTON.secondary}
              >
                {guidelines.label}
              </button>
              <button
                type="button"
                aria-label={`Fermer : ${card.name}`}
                aria-disabled={!card.canClose}
                aria-describedby={card.canClose ? undefined : `${uid}-close-help`}
                disabled={pending}
                onClick={(event) => card.canClose && openMode("close", event.currentTarget)}
                className={BUTTON.discrete}
              >
                Fermer
              </button>
            </>
          )}
        </div>
        {card.editable && !card.canClose && (
          <p id={`${uid}-close-help`} className="text-xs text-muted">
            Un bureau ne se ferme que vide : renvoyez d&apos;abord ses agents.
          </p>
        )}
        {mode !== null && (
          <div
            ref={panel}
            role="group"
            aria-label={
              mode === "rename"
                ? `Renommer ${card.name}`
                : mode === "ambiance"
                  ? `Changer l'ambiance de ${card.name}`
                  : mode === "tools"
                    ? `Outils du bureau ${card.name}`
                    : mode === "project"
                      ? `Choisir le projet de ${card.name}`
                      : `Fermer ${card.name}`
            }
            onKeyDown={onPanelKey}
            className="mt-1 flex flex-col gap-3 rounded-xl border border-line bg-surface p-3"
          >
            {mode === "rename" && (
              <form onSubmit={rename} noValidate className="flex flex-col gap-2">
                <label htmlFor={`${uid}-rename`} className="text-sm font-bold">
                  Nouveau nom
                </label>
                <input
                  id={`${uid}-rename`}
                  type="text"
                  autoComplete="off"
                  maxLength={MAX_NAME_LENGTH}
                  value={name}
                  disabled={pending}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={error !== null}
                  className={FIELD}
                />
                <div className="flex gap-2">
                  <button type="submit" disabled={pending} className={BUTTON.primary}>
                    {pending ? "Enregistrement…" : "Enregistrer"}
                  </button>
                  <button type="button" onClick={leaveMode} disabled={pending} className={quiet}>
                    Annuler
                  </button>
                </div>
              </form>
            )}
            {mode === "project" && (
              <form onSubmit={saveProject} noValidate className="flex flex-col gap-2">
                {chooseProject.canChoose ? (
                  <fieldset disabled={pending} className="min-w-0 border-0 p-0">
                    <ProjectField
                      uid={`${uid}-card`}
                      value={project}
                      onChange={setProject}
                      error={undefined}
                      catalogue={projectCatalogue}
                      linked={linked}
                    />
                  </fieldset>
                ) : (
                  <p role="status" className="text-sm text-ink">
                    {chooseProject.explanation}
                  </p>
                )}
                <div className="flex gap-2">
                  {chooseProject.canChoose && (
                    <button
                      type="submit"
                      disabled={pending || project.trim() === ""}
                      className={BUTTON.primary}
                    >
                      {pending ? "Enregistrement…" : "Enregistrer"}
                    </button>
                  )}
                  <button type="button" onClick={leaveMode} disabled={pending} className={quiet}>
                    {chooseProject.canChoose ? "Annuler" : "Fermer"}
                  </button>
                </div>
              </form>
            )}
            {mode === "ambiance" && (
              <fieldset disabled={pending} className="flex min-w-0 flex-col gap-2 border-0 p-0">
                <legend className="mb-1 text-sm font-bold">
                  Ambiance actuelle : {ambianceLabel(card.ambiance)}
                </legend>
                <AmbiancePicker name={`${uid}-ambiance`} value={ambiance} onChange={setAmbiance} />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending || ambiance === card.ambiance}
                    onClick={() =>
                      void apply({ ambiance }, `Ambiance : ${ambianceLabel(ambiance)}.`)
                    }
                    className={BUTTON.primary}
                  >
                    {pending ? "Enregistrement…" : "Appliquer"}
                  </button>
                  <button type="button" onClick={leaveMode} className={quiet}>
                    Annuler
                  </button>
                </div>
              </fieldset>
            )}
            {mode === "tools" && (
              <OfficeToolsPanel
                officeId={card.id}
                pending={pending}
                onPendingChange={setPending}
                onSaved={(message) => {
                  setNotice(message);
                  setMode(null);
                  restoreFocus();
                }}
                onCancel={leaveMode}
              />
            )}
            {mode === "close" && (
              <div className="flex flex-col gap-2">
                <p className="text-sm">
                  Fermer le bureau « {card.name} » ? La pièce disparaît de l&apos;étage.
                </p>
                {closeNotice && (
                  <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
                    {closeNotice}
                  </p>
                )}
                {guidelinesNotice && (
                  <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm font-medium text-warning">
                    {guidelinesNotice}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void close()}
                    className={BUTTON.danger}
                  >
                    {pending ? "Fermeture…" : "Fermer le bureau"}
                  </button>
                  <button type="button" onClick={leaveMode} disabled={pending} className={quiet}>
                    Annuler
                  </button>
                </div>
              </div>
            )}
            {error && (
              <p role="alert" className="text-sm font-medium text-danger">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
