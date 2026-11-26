import { CheckIcon, HandIcon } from "@/shared/ui/icons";
import type { Capability } from "../domain/recruitment-catalogue";

/**
 * « Ce qu'il sait faire » : ✓ vert pour la lecture ; main ambre pour ce qui demande l'accord (texte
 * masqué « vous demande avant » pour les lecteurs d'écran, l'icône seule ne dit rien).
 */
export function CapabilityList({
  capabilities,
  label,
  className = "",
}: {
  capabilities: readonly Capability[];
  label: string;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={`flex flex-col gap-1.5 text-sm ${className}`}>
      {capabilities.map((capability) => (
        <li key={capability.kind} className="flex items-center gap-2">
          {capability.asksFirst ? (
            <HandIcon className="size-4 shrink-0 text-[#B45309]" />
          ) : (
            <CheckIcon className="size-4 shrink-0 text-[#15803D]" />
          )}
          <span>
            {capability.label}
            {capability.asksFirst && <span className="sr-only"> : vous demande avant</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
