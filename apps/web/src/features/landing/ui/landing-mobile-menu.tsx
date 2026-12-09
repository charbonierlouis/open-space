"use client";

import { useRef, type ReactNode } from "react";
import { shouldCloseMenu } from "./menu-dismissal";

/**
 * Seul composant client de la landing page : un `<details>` qui se referme à Échap et au clic sur
 * un lien. Sans JavaScript, il reste un menu fonctionnel (ouverture et fermeture par le résumé).
 */
export function LandingMobileMenu({ label, children }: { label: string; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  const close = () => {
    if (details.current) details.current.open = false;
  };
  return (
    <details
      ref={details}
      className="group relative md:hidden"
      onKeyDown={(e) => {
        if (shouldCloseMenu({ type: "keydown", key: e.key })) {
          close();
          details.current?.querySelector("summary")?.focus();
        }
      }}
      onClick={(e) => {
        if (shouldCloseMenu({ type: "click", targetTag: (e.target as HTMLElement).tagName })) {
          close();
        }
      }}
    >
      <summary className="flex cursor-pointer list-none items-center rounded-xl border border-white/30 px-4 py-2 text-sm font-bold marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5EEAD4] [&::-webkit-details-marker]:hidden">
        {label}
      </summary>
      {children}
    </details>
  );
}
