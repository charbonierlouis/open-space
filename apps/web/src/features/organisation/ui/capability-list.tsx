import { CheckIcon, CloseIcon, HandIcon } from "@/shared/ui/icons";
import type { PermissionSection, PermissionSections } from "./shop-view";

function Section({
  section,
  tone,
}: {
  section: PermissionSection;
  tone: "free" | "ask" | "never";
}) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-bold tracking-wide text-[#5B5A66] uppercase">{section.title}</p>
      <ul aria-label={section.title} className="flex flex-col gap-1.5 text-sm">
        {section.labels.map((label) => (
          <li key={label} className="flex items-center gap-2">
            {tone === "ask" && <HandIcon className="size-4 shrink-0 text-[#B45309]" />}
            {tone === "free" && <CheckIcon className="size-4 shrink-0 text-[#15803D]" />}
            {tone === "never" && (
              <CloseIcon aria-hidden="true" className="size-4 shrink-0 text-[#B91C1C]" />
            )}
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Permissions d'un agent : ✓ ce qu'il fait sans demander ; main ambre ce qu'il demandera avant de
 * faire ; croix ce qu'il ne fera jamais (#69, refusé d'office). Chaque section est titrée : l'état ne
 * repose jamais sur l'icône ni la couleur seules.
 */
export function CapabilityList({ sections }: { sections: PermissionSections }) {
  return (
    <div className="flex flex-col gap-2">
      {sections.free && <Section section={sections.free} tone="free" />}
      {sections.ask && <Section section={sections.ask} tone="ask" />}
      {sections.never && <Section section={sections.never} tone="never" />}
      <p className="text-xs text-[#5B5A66]">{sections.closing}</p>
    </div>
  );
}
