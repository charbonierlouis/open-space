"use client";

import type { DragEvent, ReactNode } from "react";
import type { TaskStatus } from "@open-space/shared/domain";

const TONES: Record<TaskStatus, { box: string; title: string; drop: string }> = {
  backlog: { box: "bg-surface2", title: "text-muted", drop: "outline-line-strong" },
  todo: { box: "bg-accent/10", title: "text-accent", drop: "outline-accent" },
  in_progress: { box: "bg-success/10", title: "text-success", drop: "outline-success" },
  review: { box: "bg-warning/10", title: "text-warning", drop: "outline-warning" },
  done: { box: "bg-success/10", title: "text-success", drop: "outline-success" },
};

const EMPTY: Record<TaskStatus, string> = {
  backlog: "Rien de noté pour le moment.",
  todo: "Aucune tâche en attente.",
  in_progress: "Personne ne travaille en ce moment.",
  review: "Aucun résultat à valider.",
  done: "Rien de terminé pour le moment.",
};

/**
 * Une colonne du tableau : une `section` nommée (« Backlog, 3 tâches »), avec son titre, son nombre et
 * ses cartes. C'est aussi une cible de dépôt : en pointillés quand la carte glissée peut y être déposée.
 */
export function TaskColumn({
  status,
  title,
  subtitle,
  count,
  label,
  highlight,
  onDragOver,
  onDragLeave,
  onDrop,
  footer,
  children,
}: {
  status: TaskStatus;
  title: string;
  subtitle: string;
  count: number;
  label: string;
  /** Une carte glissée peut être déposée ici. */
  highlight: boolean;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const tone = TONES[status];
  return (
    <section
      aria-label={label}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 rounded-[18px] p-3 max-[819px]:flex-none max-[819px]:bg-transparent max-[819px]:p-0 ${tone.box} ${
        highlight ? `outline-2 -outline-offset-2 outline-dashed ${tone.drop}` : ""
      }`}
    >
      <header className="flex items-center justify-between px-1 pt-0.5 max-[819px]:hidden">
        <span className="flex flex-col">
          <strong className={`text-sm ${tone.title}`}>{title}</strong>
          <span className="text-[11px] text-muted">{subtitle}</span>
        </span>
        <span
          aria-hidden="true"
          className={`flex h-6 min-w-6 items-center justify-center rounded-full bg-surface px-2 text-xs font-extrabold ${tone.title}`}
        >
          {count}
        </span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-0.5 max-[819px]:overflow-visible">
        {count === 0 && <p className="px-1 py-2 text-xs text-muted">{EMPTY[status]}</p>}
        {children}
        {footer}
      </div>
    </section>
  );
}
