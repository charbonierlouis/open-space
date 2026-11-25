"use client";

import { useId, useState } from "react";
import { CreateOfficeForm } from "./create-office-form";
import { useOrganisation } from "./organisation-provider";
import { RecruitmentAgency } from "./recruitment-agency";
import { UNAVAILABLE_DETAIL, UNAVAILABLE_TITLE, headcountLabel } from "./organisation-view";

const btn =
  "rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50";
const outline = `${btn} border border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800`;

/** Bureaux de l'étage : liste, bureau ciblé, création, et repli quand les données sont indisponibles. */
export function OrganisationPanel() {
  const { status, offices, agentsByOffice, focusedOffice, focusOffice, showFloor, reload } =
    useOrganisation();
  const [creating, setCreating] = useState(false);
  const uid = useId();
  const focusedAgents = focusedOffice ? (agentsByOffice[focusedOffice.id] ?? []) : [];

  return (
    <section
      aria-label="Bureaux"
      className="w-full max-w-md self-center px-4 text-left sm:fixed sm:bottom-4 sm:left-4 sm:w-96 sm:max-w-[calc(100vw-2rem)] sm:self-auto sm:p-0"
    >
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-xl border border-zinc-200 bg-white/90 p-3 shadow-sm backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/90">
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
          // Collé en haut du panneau qui défile : le bureau ciblé et « Vue d'ensemble » restent visibles.
          <section
            aria-label="Bureau ciblé"
            className="sticky -top-3 z-10 -mx-3 -mt-3 flex flex-col gap-1 border-b border-zinc-200 bg-white px-3 pt-3 pb-2 dark:border-zinc-800 dark:bg-zinc-950"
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
                            ? "bg-blue-600 text-white"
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

        {status === "ready" && (
          <div>
            <button
              type="button"
              aria-expanded={creating}
              aria-controls={`${uid}-create`}
              onClick={() => setCreating((open) => !open)}
              className={outline}
            >
              {creating ? "Masquer le formulaire" : "Nouveau bureau"}
            </button>
            <div id={`${uid}-create`} hidden={!creating} className="mt-3">
              {creating && <CreateOfficeForm />}
            </div>
          </div>
        )}

        <RecruitmentAgency />
      </div>
    </section>
  );
}
