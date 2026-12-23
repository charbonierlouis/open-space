/** Interrupteur partagé, sous son nom historique dans ce contexte. */
export { Switch as ToolSwitch } from "@/shared/ui/switch";

/** Pastille à initiale d'un outil (jamais de logo de service). */
export function ToolBadge({ initial }: { initial: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent/10 text-sm font-bold text-accent"
    >
      {initial}
    </span>
  );
}
