"use client";

import { FOCUS_RING } from "@/shared/ui/focus-ring";
import type { CreatedTaskItem, TaskOriginView, WorkflowOrigin } from "./agent-origin-view";

/** Badge de la carte : la tâche a été créée par un agent. */
export function CreatedByBadge({ label }: { label: string }) {
  return (
    <p className="-mt-1 flex items-center gap-1.5 self-start rounded-md bg-[#EEF2FF] px-2 py-0.5 text-xs font-bold text-[#3730A3]">
      <span aria-hidden="true">✦</span>
      <span className="min-w-0 break-words">{label}</span>
    </p>
  );
}

/** Liste « Tâches créées » d'une tâche source : titre et colonne de chacune. */
export function CreatedTasksList({
  items,
  labelledBy,
}: {
  items: readonly CreatedTaskItem[];
  labelledBy?: string;
}) {
  return (
    <ul aria-labelledby={labelledBy} className="flex list-disc flex-col gap-1 pl-5 text-xs">
      {items.map((item) => (
        <li key={item.id} className="break-words">
          {item.title} <span className="text-[#4B4A55]">({item.statusLabel})</span>
        </li>
      ))}
    </ul>
  );
}

/** Sur la carte de la tâche source : « Tâches créées (n) », dépliable au clavier. */
export function CreatedTasksDisclosure({ items }: { items: readonly CreatedTaskItem[] }) {
  return (
    <details className="rounded-[10px] bg-[#F5F3EF] px-2 py-1 text-xs text-[#34333D]">
      <summary className={`min-h-6 cursor-pointer font-bold ${FOCUS_RING}`}>
        Tâches créées ({items.length})
      </summary>
      <div className="mt-1">
        <CreatedTasksList items={items} />
      </div>
    </details>
  );
}

/** Dans le détail d'une tâche : « Créée par Ada depuis « … » », avec le lien vers la source si elle existe. */
export function TaskOriginNote({
  origin,
  onOpenSource,
}: {
  origin: TaskOriginView;
  onOpenSource: (taskId: string) => void;
}) {
  const { source } = origin;
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="rounded-xl bg-[#EEF2FF] px-3 py-2 text-sm font-bold break-words text-[#3730A3]">
        <span aria-hidden="true">✦ </span>
        {origin.text}
      </p>
      {source && (
        <button
          type="button"
          onClick={() => onOpenSource(source.id)}
          className={`min-h-11 rounded-lg px-1 text-left text-sm font-bold text-[#4338CA] underline enabled:hover:bg-[#EEF2FF] ${FOCUS_RING}`}
        >
          Voir la tâche source
        </button>
      )}
    </div>
  );
}

/** Dans la liste des workflows : « Créé par Ada », puis « depuis « … » ». */
export function WorkflowOriginLine({ origin }: { origin: WorkflowOrigin }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <CreatedByBadge label={origin.badge} />
      <p className="text-sm break-words text-[#34333D]">{origin.detail}</p>
    </div>
  );
}

/** Dans le détail d'une tâche : « Workflow lancé par Ada ». */
export function StartedByNote({ label }: { label: string }) {
  return (
    <p className="self-start rounded-xl bg-[#EEF2FF] px-3 py-2 text-sm font-bold break-words text-[#3730A3]">
      <span aria-hidden="true">✦ </span>
      {label}
    </p>
  );
}
