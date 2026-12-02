import type { ReactNode } from "react";
import { BuildingIcon } from "@/shared/ui/icons";

const PROMISES = [
  "Vos bureaux, agents et tâches enregistrés dans votre compte",
  "Retrouvez-les sur n'importe quel navigateur",
  "Votre ordinateur reste relié appareil par appareil",
];

/**
 * Mise en page des pages de connexion et d'inscription : la scène floutée derrière (halos de
 * couleur), la promesse à gauche, la carte à droite ; sur mobile, la carte prend toute la largeur.
 */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <main className="relative isolate flex min-h-dvh flex-1 items-center justify-center overflow-hidden bg-[#2E2A45] px-4 py-10 sm:px-8">
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <div className="absolute -top-24 -left-24 size-96 rounded-full bg-[#4F46E5] opacity-60 blur-3xl" />
        <div className="absolute right-0 bottom-0 size-[28rem] rounded-full bg-[#0F766E] opacity-40 blur-3xl" />
        <div className="absolute top-1/3 left-1/2 size-72 rounded-full bg-[#B45309] opacity-30 blur-3xl" />
      </div>
      <div className="grid w-full max-w-6xl items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <section className="flex flex-col gap-6 text-white max-lg:items-center max-lg:text-center">
          <p className="flex items-center gap-3 text-lg font-bold">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#4F46E5]">
              <BuildingIcon className="size-6" />
            </span>
            Open Space
          </p>
          <h1 className="text-3xl leading-tight font-bold text-balance lg:text-5xl">
            Votre équipe d&apos;agents, toujours là où vous l&apos;avez laissée.
          </h1>
          <ul className="flex flex-col gap-3 text-base font-semibold text-white/90 max-lg:hidden">
            {PROMISES.map((promise) => (
              <li key={promise} className="flex items-start gap-3">
                <span aria-hidden="true" className="text-[#5EEAD4]">
                  ✓
                </span>
                {promise}
              </li>
            ))}
          </ul>
        </section>
        <div className="flex w-full justify-center lg:justify-end">
          <div className="w-full max-w-md max-sm:max-w-none">{children}</div>
        </div>
      </div>
    </main>
  );
}
