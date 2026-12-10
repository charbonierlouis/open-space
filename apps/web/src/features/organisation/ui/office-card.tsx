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
import { flushSync } from "react-dom";
import { FOCUS_RING } from "@/shared/ui/focus-ring";
import { FolderIcon, MoreIcon } from "@/shared/ui/icons";
import { MAX_NAME_LENGTH } from "../domain/entity";
import type { Ambiance } from "../domain/ambiance";
import type { OfficeChanges } from "../domain/office";
import type { Result } from "../domain/result";
import type { ChangeOfficeFailure } from "../application/change-office-from-browser";
import { AmbiancePicker } from "./ambiance-picker";
import type { ProjectCatalogue } from "../application/project-catalogue";
import { CHOOSE_PROJECT_LABEL, chooseProjectView, type OfficeCardView } from "./office-cards-view";
import { describeActionFailure, routeActionFailure } from "./office-errors-view";
import { ambianceLabel } from "./office-options-view";
import { menuPlacement } from "./menu-placement";
import { OfficePreview } from "./office-preview";
import { OfficeToolsPanel } from "./office-tools-panel";
import { ProjectField } from "./project-field";

type Mode = "rename" | "ambiance" | "tools" | "close" | "project";

const secondary =
  "min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-[#4338CA] bg-[#EEF2FF] hover:bg-[#E0E7FF] disabled:cursor-not-allowed disabled:opacity-50 " +
  FOCUS_RING;
const quiet =
  "min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-[#1C1B22] hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 " +
  FOCUS_RING;
const menuItem =
  "flex min-h-11 w-full items-center rounded-xl px-3 py-2 text-left text-sm font-semibold text-[#1C1B22] enabled:hover:bg-zinc-100 aria-disabled:cursor-not-allowed aria-disabled:text-[#5B5A66] " +
  FOCUS_RING;

/**
 * Carte d'un bureau (« Mes bureaux ») : aperçu, nom, projet, avatars, « N / M postes », « Y aller » et
 * menu « … » (renommer, changer d'ambiance, outils, fermer si vide). Les actions du menu ouvrent un
 * panneau dans la carte ; leur refus (API) est affiché dans la carte, en français clair.
 */
export function OfficeCard({
  card,
  occupantColors,
  onGoTo,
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [placement, setPlacement] = useState<"above" | "below">("below");
  const [mode, setMode] = useState<Mode | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState(card.name);
  const [ambiance, setAmbiance] = useState<Ambiance>(card.ambiance);
  const [project, setProject] = useState("");
  const chooseProject = chooseProjectView({ linked });
  const menuButton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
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

  // Menu ouvert : vers le bas sauf si la zone qui défile n'a pas la place (mesuré avant la peinture).
  useLayoutEffect(() => {
    if (!menuOpen) return;
    const button = menuButton.current;
    const list = menu.current?.parentElement;
    if (!button || !list) return;
    const bounds = (
      button.closest("[data-modal-scroll]") ?? document.documentElement
    ).getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    setPlacement(
      menuPlacement({
        spaceAbove: rect.top - bounds.top,
        spaceBelow: bounds.bottom - rect.bottom,
        menuHeight: list.offsetHeight + 8,
      }),
    );
  }, [menuOpen]);

  // Menu ouvert : le focus entre sur le premier choix ; un appui hors du menu le ferme.
  useEffect(() => {
    if (!menuOpen) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !menuButton.current?.contains(target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [menuOpen]);

  // Panneau ouvert : le focus entre sur son premier contrôle. Pendant l'envoi les contrôles sont
  // désactivés (le navigateur perd alors le focus) : il y revient quand l'action est terminée.
  useEffect(() => {
    if (mode === null || pending) return;
    const current = panel.current;
    if (!current || current.contains(document.activeElement)) return;
    current.querySelector<HTMLElement>("input:checked, input, select, button")?.focus();
    current.scrollIntoView({ block: "nearest" });
  }, [mode, pending]);

  const openMode = (next: Mode) => {
    setMenuOpen(false);
    setError(null);
    setNotice(null);
    setName(card.name);
    setAmbiance(card.ambiance);
    setProject("");
    setMode(next);
  };

  const leaveMode = () => {
    setMode(null);
    setError(null);
    menuButton.current?.focus();
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    if (event.key === "Escape") {
      // Gère Échap lui-même : sinon le <dialog> se fermerait aussi.
      event.preventDefault();
      event.stopPropagation();
      setMenuOpen(false);
      menuButton.current?.focus();
    } else if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(items.length - 1);
    else if (event.key === "Tab") setMenuOpen(false);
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
    const route = routeActionFailure({ cardMounted: menuButton.current !== null, message });
    if (route.inCard !== null) setError(route.inCard);
    if (route.inWindow !== null) onActionFailed(route.inWindow);
    if (route.vanished) onVanished();
  };

  const apply = async (changes: OfficeChanges, done: string) => {
    onActionFailed(null);
    setPending(true);
    setError(null);
    const result = await onUpdate(changes);
    // Rendu tout de suite : le bouton « … » est réactivé (il est désactivé pendant l'envoi) avant de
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
    // Carte disparue entre-temps (bureau supprimé par la relecture) : le focus va à « Nouveau bureau ».
    if (menuButton.current) menuButton.current.focus();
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
      aria-labelledby={`${uid}-title`}
      className="relative flex h-full flex-col overflow-visible rounded-[22px] bg-white p-3 shadow-[0_0_0_1px_#E4E4EB,0_2px_10px_rgba(28,27,34,0.06)]"
    >
      <div className="h-[132px] overflow-hidden rounded-2xl bg-[#F4F4F8]">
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
          <p className="flex min-w-0 items-center gap-1.5 text-sm text-[#5B5A66]">
            <FolderIcon className="size-4 shrink-0" />
            <span className="min-w-0 truncate">
              Projet : <span className="font-mono">{card.projectLine}</span>
            </span>
          </p>
        ) : (
          card.projectLine !== null && <p className="text-sm text-[#5B5A66]">{card.projectLine}</p>
        )}
        {card.needsProject && (
          <div className="flex flex-col items-start gap-1">
            <p className="text-sm font-semibold text-amber-800">Aucun projet pour l&apos;instant</p>
            <button
              type="button"
              onClick={() => openMode("project")}
              aria-label={`${CHOOSE_PROJECT_LABEL} : ${card.name}`}
              className={secondary}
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
                  className="flex size-8 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-[#1C1B22]"
                  style={{ background: avatar.background }}
                >
                  <span aria-hidden="true">{avatar.initial}</span>
                  <span className="sr-only">{avatar.name}</span>
                </li>
              ))}
            </ul>
          ) : (
            <span className="text-sm text-[#5B5A66]">Aucun agent</span>
          )}
          {card.seatsLabel !== null && (
            <span className="text-sm font-bold whitespace-nowrap">{card.seatsLabel}</span>
          )}
        </div>
        {notice && (
          <p role="status" className="text-sm font-medium text-green-800">
            {notice}
          </p>
        )}
        {error && mode === null && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {error}
          </p>
        )}
        {card.badge !== null && (
          <p className="self-start rounded-full bg-[#FEF3C7] px-3 py-1.5 text-xs font-bold text-[#92400E]">
            {card.badge}
          </p>
        )}
        <div className="mt-auto flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={onGoTo}
            className={`${secondary} flex-1`}
            aria-label={`Y aller : ${card.name}`}
          >
            Y aller
          </button>
          {card.editable && (
            <div className="relative">
              <button
                ref={menuButton}
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? `${uid}-menu` : undefined}
                aria-label={`Actions du bureau ${card.name}`}
                disabled={pending}
                onClick={() => setMenuOpen((open) => !open)}
                className={`flex size-11 items-center justify-center rounded-xl text-[#1C1B22] hover:bg-zinc-100 disabled:opacity-50 ${FOCUS_RING}`}
              >
                <MoreIcon />
              </button>
              {menuOpen && (
                <div
                  className={`absolute right-0 z-10 w-60 rounded-2xl bg-white p-1.5 shadow-[0_0_0_1px_#E4E4EB,0_8px_24px_rgba(28,27,34,0.2)] ${placement === "below" ? "top-full mt-2" : "bottom-full mb-2"}`}
                >
                  <div
                    ref={menu}
                    id={`${uid}-menu`}
                    role="menu"
                    aria-label={`Actions du bureau ${card.name}`}
                    onKeyDown={onMenuKey}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openMode("rename")}
                      className={menuItem}
                    >
                      Renommer
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openMode("ambiance")}
                      className={menuItem}
                    >
                      Changer d&apos;ambiance
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => openMode("tools")}
                      className={menuItem}
                    >
                      Outils du bureau
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      aria-disabled={!card.canClose}
                      aria-describedby={card.canClose ? undefined : `${uid}-close-help`}
                      onClick={() => card.canClose && openMode("close")}
                      className={menuItem}
                    >
                      Fermer le bureau
                    </button>
                  </div>
                  {!card.canClose && (
                    <p id={`${uid}-close-help`} className="px-3 pb-2 text-xs text-[#5B5A66]">
                      Un bureau ne se ferme que vide : renvoyez d&apos;abord ses agents.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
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
            className="mt-1 flex flex-col gap-3 rounded-2xl bg-[#F4F4F8] p-3"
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
                  className={`min-h-11 w-full rounded-xl border border-[#D4D4DE] bg-white px-3 py-2 text-sm aria-[invalid=true]:border-red-600 ${FOCUS_RING}`}
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={pending}
                    className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
                  >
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
                  <p role="status" className="text-sm text-[#3F3E4A]">
                    {chooseProject.explanation}
                  </p>
                )}
                <div className="flex gap-2">
                  {chooseProject.canChoose && (
                    <button
                      type="submit"
                      disabled={pending || project.trim() === ""}
                      className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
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
                    className={`min-h-11 rounded-xl bg-[#4F46E5] px-4 py-2 text-sm font-bold text-white hover:bg-[#4338CA] disabled:opacity-50 ${FOCUS_RING}`}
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
                  menuButton.current?.focus();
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
                  <p className="rounded-xl bg-[#FEF3C7] px-3 py-2 text-sm font-medium text-[#78350F]">
                    {closeNotice}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void close()}
                    className={`min-h-11 rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50 ${FOCUS_RING}`}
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
              <p role="alert" className="text-sm font-medium text-red-700">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
