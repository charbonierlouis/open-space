import type { HistoryItem, HistoryTone } from "./workflow-run-view";

const BADGE: Record<HistoryTone, string> = {
  ok: "bg-success/10 text-success",
  ko: "bg-danger/10 text-danger",
  failed: "bg-danger/10 text-danger",
  running: "bg-success/10 text-success",
  pending: "bg-warning/10 text-warning",
};

/**
 * Historique des étapes d'un workflow : pour chacune, qui, quand et l'issue (en toutes lettres, pas
 * seulement en couleur) ; les remarques d'un relecteur sont lisibles en entier, le compte rendu de
 * l'étape se déplie. Tout est du texte brut (jamais interprété comme HTML ou Markdown).
 */
export function WorkflowHistory({
  items,
  labelledBy,
}: {
  items: readonly HistoryItem[];
  labelledBy: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-muted">Aucune étape n&apos;a encore démarré.</p>;
  }
  return (
    <ol aria-labelledby={labelledBy} className="flex flex-col gap-2">
      {items.map((item, index) => (
        <li
          key={item.key}
          aria-current={item.tone === "running" || item.tone === "pending" ? "step" : undefined}
          className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-sm"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <strong className="min-w-0 break-words">
              {index + 1}. {item.title}
            </strong>
            <span className="text-xs text-muted">
              {item.kind} · {item.agent}
              {item.time ? ` · ${item.time}` : ""}
            </span>
            <span
              className={`ml-auto rounded-full px-2 py-0.5 text-xs font-extrabold ${BADGE[item.tone]}`}
            >
              {item.outcome}
            </span>
          </div>
          {item.comment && (
            <div className="rounded-lg bg-surface2 px-2.5 py-2">
              <p className="text-xs font-bold text-ink">{item.commentLabel}</p>
              <p className="mt-0.5 break-words whitespace-pre-wrap">{item.comment}</p>
            </div>
          )}
          {item.missingNote && <p className="text-sm text-warning">{item.missingNote}</p>}
          {item.failure && (
            <p className="text-sm font-medium break-words text-danger">{item.failure}</p>
          )}
          {item.result && (
            <details className="text-xs">
              <summary className="min-h-6 cursor-pointer font-bold text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
                Compte rendu de l&apos;étape
              </summary>
              <p className="mt-1 max-h-48 overflow-y-auto break-words whitespace-pre-wrap">
                {item.result}
              </p>
              {item.resultTruncated && (
                <p className="mt-1 font-medium text-warning">Le compte rendu est tronqué.</p>
              )}
            </details>
          )}
        </li>
      ))}
    </ol>
  );
}
