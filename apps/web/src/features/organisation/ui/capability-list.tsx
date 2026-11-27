import { CheckIcon, HandIcon } from "@/shared/ui/icons";
import type { PermissionSection, PermissionSections } from "./shop-view";

function Section({ section, ask }: { section: PermissionSection; ask: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-bold tracking-wide text-[#5B5A66] uppercase">{section.title}</p>
      <ul aria-label={section.title} className="flex flex-col gap-1.5 text-sm">
        {section.labels.map((label) => (
          <li key={label} className="flex items-center gap-2">
            {ask ? (
              <HandIcon className="size-4 shrink-0 text-[#B45309]" />
            ) : (
              <CheckIcon className="size-4 shrink-0 text-[#15803D]" />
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
 * faire ; et la promesse de l'accord pour toute autre action.
 */
export function CapabilityList({ sections }: { sections: PermissionSections }) {
  return (
    <div className="flex flex-col gap-2">
      {sections.free && <Section section={sections.free} ask={false} />}
      {sections.ask && <Section section={sections.ask} ask />}
      <p className="text-xs text-[#5B5A66]">{sections.closing}</p>
    </div>
  );
}
