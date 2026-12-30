import { BUTTON } from "@/shared/ui/button";
import { PauseIcon, PlayIcon } from "@/shared/ui/icons";
import type { TaskPauseView } from "./task-pause-view";

/** Bouton bascule, à côté de « Envoyer ». Il garde le focus pendant la demande (jamais `disabled`). */
export function TaskPauseButton({
  view,
  onPause,
  onResume,
}: {
  view: TaskPauseView;
  onPause: () => void;
  onResume: () => void;
}) {
  if (!view.visible) return null;
  const Icon = view.action === "pause" ? PauseIcon : PlayIcon;
  return (
    <button
      type="button"
      aria-disabled={view.enabled ? undefined : true}
      className={view.action === "pause" ? BUTTON.secondary : BUTTON.primary}
      onClick={() => {
        if (view.enabled) (view.action === "pause" ? onPause : onResume)();
      }}
    >
      <Icon className="size-4" />
      {view.label}
    </button>
  );
}

/** Ce que devient la tâche, au-dessus du champ. La zone reste montée : chaque changement est annoncé. */
export function TaskPauseNotice({ view }: { view: TaskPauseView }) {
  return (
    <div className="mx-6 max-sm:mx-5">
      <div role="status">
        {view.notice && (
          <p className="mb-3 rounded-xl border border-accent bg-accent/10 p-3 text-sm text-ink">
            {view.notice}
          </p>
        )}
      </div>
      <div role="alert">
        {view.error && (
          <p className="mb-3 rounded-xl border border-danger bg-danger/10 p-3 text-sm text-ink">
            {view.error}
          </p>
        )}
      </div>
    </div>
  );
}
