import type { PermissionView } from "./permission-view";

export const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

export function DetailBlock({ view }: { view: PermissionView }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-bold">{view.action}</p>
      <pre className="max-h-48 overflow-auto rounded-xl border border-line bg-night px-3 py-3 font-mono text-[13px] break-words whitespace-pre-wrap text-accent">
        {view.detail}
      </pre>
      {view.extra !== undefined && <p className="text-xs text-muted">{view.extra}</p>}
      {view.before !== undefined || view.after !== undefined ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <p className="text-[13px] text-muted">Avant</p>
            <pre className="max-h-32 overflow-auto rounded-xl border border-line bg-night p-3 font-mono text-xs break-words whitespace-pre-wrap text-accent">
              {view.before ?? ""}
            </pre>
          </div>
          <div>
            <p className="text-[13px] text-muted">Après</p>
            <pre className="max-h-32 overflow-auto rounded-xl border border-line bg-night p-3 font-mono text-xs break-words whitespace-pre-wrap text-accent">
              {view.after ?? ""}
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function RequestBody({
  view,
  note,
  onNote,
}: {
  view: PermissionView;
  note: string;
  onNote: (note: string) => void;
}) {
  return (
    <div className="space-y-4">
      <DetailBlock view={view} />
      {view.incomplete !== null && (
        <p className="rounded-xl border border-warning bg-warning/10 px-4 py-2 text-sm font-bold text-warning">
          {view.incomplete}
        </p>
      )}
      <p className="rounded-xl border border-warning/10 bg-warning/10 px-4 py-3 text-sm text-warning">
        {view.risk}
      </p>
      <details>
        <summary className={`cursor-pointer text-sm font-bold text-accent ${FOCUS_RING} rounded`}>
          Ajouter un mot pour {view.who.name} (facultatif)
        </summary>
        <label className="mt-2 block text-sm">
          <span className="sr-only">Votre mot pour {view.who.name}</span>
          <textarea
            value={note}
            onChange={(event) => onNote(event.target.value)}
            rows={2}
            maxLength={500}
            placeholder="Transmis à l'agent si vous refusez"
            className={`min-h-11 w-full rounded-xl border border-line-strong bg-night p-3 ${FOCUS_RING}`}
          />
        </label>
      </details>
    </div>
  );
}
