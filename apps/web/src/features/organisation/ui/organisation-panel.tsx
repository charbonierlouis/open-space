"use client";

import { useId, useState } from "react";
import type { FloorSlot } from "../domain/floor-slot";
import { CreateOfficeForm } from "./create-office-form";
import { useOrganisation } from "./organisation-provider";
import { UNAVAILABLE_DETAIL, UNAVAILABLE_TITLE, headcountLabel } from "./organisation-view";

const btn =
  "min-h-11 rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4F46E5] focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:opacity-50";
const outline = `${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800`;

/**
 * Contenu de la fenêtre « Bureaux » : liste, bureau ciblé, création (ouverte d'emblée si `createAt`
 * présélectionne un emplacement), et repli quand les données sont indisponibles. (Le recrutement vit dans la fenêtre « Boutique ».)
 */
export function OrganisationPanel({
  createAt = null,
  onSlotConsumed,
}: {
  createAt?: FloorSlot | null;
  /** L'emplacement présélectionné a servi (création, refus) ou a été écarté : ne plus le redonner. */
  onSlotConsumed?: () => void;
}) {
  const { status, offices, agentsByOffice, focusedOffice, focusOffice, showFloor, reload } =
    useOrganisation();
  // « Nouvelle pièce ici » (scène) ouvre la fenêtre avec le formulaire déjà ouvert sur l'emplacement.
  const [creating, setCreating] = useState(createAt !== null);
  // Venu de la scène : fixé à l'ouverture (la disposition ne bouge pas quand l'emplacement est consommé).
  const [fromScene] = useState(createAt !== null);
  const uid = useId();
  const focusedAgents = focusedOffice ? (agentsByOffice[focusedOffice.id] ?? []) : [];

  const createSection = status === "ready" && (
    <div>
      <button
        type="button"
        aria-expanded={creating}
        aria-controls={`${uid}-create`}
        onClick={() => {
          // Masquer le formulaire abandonne l'emplacement présélectionné : il ne resservira pas.
          if (creating) onSlotConsumed?.();
          setCreating((open) => !open);
        }}
        className={outline}
      >
        {creating ? "Masquer le formulaire" : "Nouveau bureau"}
      </button>
      <div id={`${uid}-create`} hidden={!creating} className="mt-3">
        {creating && <CreateOfficeForm slot={createAt} onSlotConsumed={onSlotConsumed} />}
      </div>
    </div>
  );

  return (
    <section aria-label="Bureaux" className="text-left">
      <div className="flex flex-col gap-3">
        {/* Venu de « Nouvelle pièce ici » : le formulaire passe avant la liste, il est visible d'emblée. */}
        {fromScene && createSection}
        {status === "loading" && (
          <p role="status" className="text-sm text-zinc-600 dark:text-zinc-400">
            Chargement des bureaux…
          </p>
        )}

        {status === "unavailable" && (
          <div role="status" className="text-sm">
            <p className="font-medium text-amber-800 dark:text-amber-300">{UNAVAILABLE_TITLE}</p>
            <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">{UNAVAILABLE_DETAIL}</p>
            <button type="button" onClick={reload} className={`${outline} mt-2`}>
              Réessayer
            </button>
          </div>
        )}

        {focusedOffice && (
          // Le bureau ciblé et « Vue d'ensemble » ; la pilule flottante les garde accessibles hors fenêtre.
          <section
            aria-label="Bureau ciblé"
            className="flex flex-col gap-1 border-b border-zinc-200 pb-2 dark:border-zinc-800 dark:bg-zinc-950"
          >
            <h2 className="text-lg font-semibold">{focusedOffice.name}</h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              Dossier de travail :{" "}
              <code className="font-mono break-all">{focusedOffice.workingDirectory}</code>
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {headcountLabel(focusedAgents.length, focusedOffice.seats)}
            </p>
            <button type="button" onClick={showFloor} className={`${outline} mt-1 self-start`}>
              Vue d&apos;ensemble
            </button>
          </section>
        )}

        {focusedOffice && focusedAgents.length > 0 && (
          <ul
            aria-label="Agents du bureau ciblé"
            className="text-xs text-zinc-700 dark:text-zinc-300"
          >
            {focusedAgents.map((agent) => (
              <li key={agent.id}>
                {agent.name} · {agent.role}
              </li>
            ))}
          </ul>
        )}

        {status === "ready" && (
          <nav aria-label="Liste des bureaux">
            {offices.length === 0 ? (
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Aucun bureau pour l&apos;instant. Créez-en un ci-dessous.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {offices.map((office) => {
                  const current = office.id === focusedOffice?.id;
                  return (
                    <li key={office.id}>
                      <button
                        type="button"
                        aria-current={current ? "true" : undefined}
                        onClick={() => focusOffice(office.id)}
                        className={`${btn} flex w-full items-baseline justify-between gap-2 text-left ${
                          current
                            ? "bg-[#4F46E5] text-white"
                            : "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                        }`}
                      >
                        <span className="truncate">{office.name}</span>
                        <span className="shrink-0 text-xs font-normal opacity-80">
                          {headcountLabel(agentsByOffice[office.id]?.length ?? 0, office.seats)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </nav>
        )}

        {!fromScene && createSection}
      </div>
    </section>
  );
}
