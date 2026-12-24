"use client";

import { useEffect, useRef, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { BUTTON, chipClass } from "@/shared/ui/button";
import { Callout } from "@/shared/ui/callout";
import { PlusIcon } from "@/shared/ui/icons";
import { CARD } from "@/shared/ui/surface";
import { AgentGroupDeletion, AgentGroupForm } from "./agent-group-dialogs";
import { groupCards, groupOffices, groupsSummary, ORDER_HINT } from "./agent-groups-view";
import { useOrganisation } from "./organisation-provider";

type Dialog =
  | { readonly kind: "none" }
  | { readonly kind: "create" }
  | { readonly kind: "edit" | "delete"; readonly id: Id };

const NONE: Dialog = { kind: "none" };

/**
 * Onglet « Groupes » de « Mon équipe » (#414) : les groupes de chaque bureau, qui est libre, création,
 * modification et suppression. Une fenêtre fermée rend le focus au bouton qui l'a ouverte ; le groupe
 * supprimé, à « Créer un groupe ».
 */
export function AgentGroupsPanel({ onOpenTask }: { onOpenTask?: (taskId: Id) => void }) {
  const { status, groupsStatus, offices, agentsByOffice, groups, tasks, reload } =
    useOrganisation();
  const [chosenOffice, setOffice] = useState<Id | null>(null);
  const [dialog, setDialog] = useState<Dialog>(NONE);
  const [notice, setNotice] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  const rooms = groupOffices(offices);
  // Un bureau fermé entre-temps ne filtre plus rien.
  const officeId = rooms.some((office) => office.id === chosenOffice) ? chosenOffice : null;
  const cards = groupCards({ offices, agentsByOffice, groups, tasks, officeId });
  const target =
    dialog.kind === "edit" || dialog.kind === "delete"
      ? groups.find((group) => group.id === dialog.id)
      : undefined;

  useEffect(() => {
    if (dialog.kind !== "none" || focusNext.current === null) return;
    const wanted = root.current?.querySelector<HTMLElement>(`[data-focus="${focusNext.current}"]`);
    focusNext.current = null;
    (wanted ?? root.current?.querySelector<HTMLElement>('[data-focus="create"]'))?.focus();
  }, [dialog]);

  const open = (next: Dialog) => {
    setNotice("");
    setDialog(next);
  };
  const close = (message = "", focus?: string) => {
    focusNext.current =
      focus ??
      (dialog.kind === "edit" || dialog.kind === "delete"
        ? `${dialog.kind}-${dialog.id}`
        : "create");
    setNotice(message);
    setDialog(NONE);
  };

  if (status === "loading") {
    return (
      <p role="status" className="px-6 pb-6 text-sm text-muted max-sm:px-5">
        Chargement de vos groupes…
      </p>
    );
  }
  if (status === "unavailable" || groupsStatus === "unavailable") {
    return (
      <div className="px-6 pb-6 max-sm:px-5">
        <Callout tone="danger" role="alert" title="Impossible de charger les groupes">
          <p className="text-sm text-muted">Vérifiez votre connexion, puis réessayez.</p>
          <button type="button" onClick={reload} className={`${BUTTON.secondary} self-start`}>
            Réessayer
          </button>
        </Callout>
      </div>
    );
  }

  return (
    <div ref={root} className="flex flex-col gap-4 px-6 pb-6 max-sm:px-5">
      <p className="text-sm font-medium text-muted">{groupsSummary(groups, tasks)}</p>
      <p role="status" className={notice ? "text-sm font-medium text-success" : "sr-only"}>
        {notice}
      </p>

      {groups.length === 0 ? (
        <div className={`${CARD} flex flex-col gap-1`}>
          <p className="text-sm font-bold">Créez votre premier groupe</p>
          <p className="text-sm text-muted">
            Confiez une tâche à plusieurs agents : le premier libre la prend.
          </p>
        </div>
      ) : (
        <>
          <div role="group" aria-label="Filtrer par bureau" className="flex flex-wrap gap-2">
            {[{ id: null, name: "Tous" }, ...rooms].map((room) => (
              <button
                key={room.id ?? ""}
                type="button"
                aria-pressed={room.id === officeId}
                onClick={() => setOffice(room.id)}
                className={`${chipClass(room.id === officeId)} max-w-full truncate`}
              >
                {room.name}
              </button>
            ))}
          </div>
          <p className="text-sm text-muted">{ORDER_HINT}</p>
          {cards.length === 0 ? (
            <p role="status" className="text-sm text-muted">
              Aucun groupe dans ce bureau pour l&apos;instant.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {cards.map((card) => (
                <li key={card.id} className={`${CARD} flex flex-col gap-2.5`}>
                  <div className="min-w-0">
                    <p className="font-bold break-words">{card.name}</p>
                    <p className="text-sm break-words text-muted">{card.members}</p>
                  </div>
                  <p
                    className={`text-sm font-medium ${card.availability.tone === "success" ? "text-success" : "text-warning"}`}
                  >
                    {card.availability.tone === "warning" && <span aria-hidden="true">⚠ </span>}
                    {card.availability.text}
                  </p>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      data-focus={`delete-${card.id}`}
                      aria-label={`Supprimer le groupe ${card.name}`}
                      onClick={() => open({ kind: "delete", id: card.id })}
                      className={BUTTON.discrete}
                    >
                      Supprimer
                    </button>
                    <button
                      type="button"
                      data-focus={`edit-${card.id}`}
                      aria-label={`Modifier le groupe ${card.name}`}
                      onClick={() => open({ kind: "edit", id: card.id })}
                      className={BUTTON.secondary}
                    >
                      Modifier
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {rooms.length === 0 && (
        <p className="text-sm text-muted">Ouvrez d&apos;abord un bureau pour y créer un groupe.</p>
      )}
      <button
        type="button"
        data-focus="create"
        disabled={rooms.length === 0}
        onClick={() => open({ kind: "create" })}
        className={`${BUTTON.primary} self-end max-sm:w-full`}
      >
        <PlusIcon className="size-4" />
        Créer un groupe
      </button>

      {(dialog.kind === "create" || (dialog.kind === "edit" && target)) && (
        <AgentGroupForm
          key={target?.id ?? "new"}
          group={target ?? null}
          initialOfficeId={officeId}
          onClose={() => close()}
          onSaved={(saved) => close(`Groupe « ${saved.name} » ${target ? "enregistré" : "créé"}.`)}
        />
      )}
      {dialog.kind === "delete" && target && (
        <AgentGroupDeletion
          group={target}
          onClose={() => close()}
          onDeleted={() => close(`Groupe « ${target.name} » supprimé.`, "create")}
          onOpenTask={onOpenTask}
        />
      )}
    </div>
  );
}
