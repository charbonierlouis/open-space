"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { BUTTON } from "@/shared/ui/button";
import { CARD } from "@/shared/ui/surface";
import type { BreakRoomFailure } from "../application/break-room-from-browser";
import { selectFreeSlots, selectOccupiedSlots } from "../application/organisation-session";
import { nearestFreeSlot, type FloorSlot } from "../domain/floor-slot";
import type { Result } from "../domain/result";
import { BREAK_ROOM_LABEL, breakRoomFailureMessage, floorRooms } from "./break-room-view";
import { FloorPlanMap } from "./floor-plan-map";
import { useOrganisation } from "./organisation-provider";
import { slotChoices } from "./slot-choice-view";
import { SlotSelect } from "./slot-select";
import { selectedSlot } from "./slot-selection";

/**
 * Salle de pause dans « Mes bureaux » (#250) : l'ajouter à un emplacement libre quand il n'y en a pas,
 * sinon la supprimer (avec confirmation). Un refus est expliqué ici ; l'étage est alors relu.
 */
export function BreakRoomSection({ onBusyChange }: { onBusyChange: (busy: boolean) => void }) {
  const organisation = useOrganisation();
  const { offices, breakRoom, addBreakRoom, removeBreakRoom } = organisation;
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chosen, setChosen] = useState<FloorSlot | null>(null);
  const [refused, setRefused] = useState<FloorSlot | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const free = selectFreeSlots(organisation);
  const nearest = refused ? nearestFreeSlot(selectOccupiedSlots(organisation), refused) : null;
  const slot = selectedSlot({ chosen, nearest, free });
  const rooms = floorRooms(offices, breakRoom);

  // Fenêtre fermée de force pendant un envoi : plus rien à attendre.
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  // Panneau ouvert : le focus entre sur son premier contrôle, et y revient après un refus.
  useEffect(() => {
    if (!open || pending) return;
    if (panel.current?.contains(document.activeElement)) return;
    panel.current?.querySelector<HTMLElement>("select, button")?.focus();
  }, [open, pending]);

  const show = () => {
    setChosen(null);
    setRefused(null);
    setError(null);
    setNotice(null);
    setOpen(true);
  };

  const hide = () => {
    flushSync(() => setOpen(false));
    opener.current?.focus();
  };

  const run = async (
    action: () => Promise<Result<unknown, BreakRoomFailure>>,
    done: string,
    target: FloorSlot | null,
  ) => {
    setPending(true);
    setError(null);
    onBusyChange(true);
    const result = await action();
    onBusyChange(false);
    if (result.ok) {
      flushSync(() => {
        setPending(false);
        setNotice(done);
      });
      hide();
      return;
    }
    const { error: failure } = result;
    setPending(false);
    setError(breakRoomFailureMessage(failure));
    setRefused(failure.kind === "rejected" ? target : null);
    // Déjà ajoutée depuis un autre onglet : il n'y a plus d'emplacement à choisir.
    if (failure.kind === "rejected" && failure.code === "break_room_exists") hide();
  };

  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape" || pending) return;
    event.preventDefault();
    event.stopPropagation();
    hide();
  };

  return (
    <section aria-labelledby={`${uid}-title`} className={`${CARD} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 id={`${uid}-title`} className="text-lg font-bold">
            {BREAK_ROOM_LABEL}
          </h3>
          <p className="text-sm text-muted">
            {breakRoom
              ? "Les agents libres des bureaux voisins viennent s'y détendre."
              : "Une pièce commune, sans poste, où les agents libres des bureaux voisins se retrouvent."}
          </p>
        </div>
        {!open && (
          <button ref={opener} type="button" onClick={show} className={BUTTON.secondary}>
            {breakRoom ? "Supprimer la salle de pause" : "Ajouter une salle de pause"}
          </button>
        )}
      </div>
      {notice && (
        <p role="status" className="px-1 text-sm font-medium text-success">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="px-1 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {open && (
        <div ref={panel} onKeyDown={onPanelKey} className="flex flex-col gap-3 px-1">
          {breakRoom ? (
            <p className="text-sm">
              Supprimer la salle de pause ? Les agents qui s&apos;y trouvent retournent à leur
              poste, et les pauses reprennent au coin café de chaque bureau.
            </p>
          ) : free.length === 0 ? (
            <p role="status" className="text-sm font-semibold">
              Plus aucun emplacement libre sur l&apos;étage.
            </p>
          ) : (
            <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3 border-0 p-0">
              <label htmlFor={`${uid}-slot`} className="text-sm font-bold">
                Emplacement de la salle de pause
              </label>
              <SlotSelect
                id={`${uid}-slot`}
                choices={slotChoices(free, rooms)}
                chosen={slot}
                onChoose={(next) => {
                  setChosen(next);
                  setRefused(null);
                }}
              />
              <div className="rounded-xl border border-line bg-night p-3">
                <FloorPlanMap
                  rooms={rooms}
                  free={free}
                  chosen={slot}
                  onChoose={(next) => {
                    setChosen(next);
                    setRefused(null);
                  }}
                  disabled={pending}
                />
              </div>
            </fieldset>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={pending} onClick={hide} className={BUTTON.secondary}>
              Annuler
            </button>
            {breakRoom ? (
              <button
                type="button"
                disabled={pending}
                onClick={() => void run(removeBreakRoom, "Salle de pause supprimée.", null)}
                className={BUTTON.danger}
              >
                {pending ? "Suppression…" : "Supprimer"}
              </button>
            ) : (
              <button
                type="button"
                disabled={pending || slot === null}
                onClick={() =>
                  slot && void run(() => addBreakRoom(slot), "Salle de pause ajoutée.", slot)
                }
                className={BUTTON.primary}
              >
                {pending ? "Ajout…" : "Ajouter ici"}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
