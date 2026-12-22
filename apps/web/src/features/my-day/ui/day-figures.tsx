import type { ReactNode } from "react";
import type { DayPanelView } from "./day-view";

/**
 * Trois chiffres de la journée et « Qui a le plus travaillé aujourd'hui » (part de chaque agent).
 * Présentation seule : les valeurs viennent de `dayPanelView`.
 */
export function DayFigures({
  children,
  view,
  figuresHeadingId,
  rankingHeadingId,
}: {
  view: DayPanelView;
  figuresHeadingId: string;
  rankingHeadingId: string;
  /** Placé entre les chiffres et le classement (utilisation de Claude). */
  children?: ReactNode;
}) {
  return (
    <>
      <section aria-labelledby={figuresHeadingId}>
        <h3 id={figuresHeadingId} className="sr-only">
          Chiffres du jour
        </h3>
        <ul className="grid grid-cols-3 gap-2.5 max-[359px]:grid-cols-2">
          {view.figures.map((figure) => (
            <li key={figure.id} className="flex min-w-0 flex-col rounded-xl bg-surface2 p-3">
              <p className="text-xs font-bold text-muted">{figure.label}</p>
              <p className="order-first text-[28px] leading-[34px] font-bold text-accent">
                {figure.value}
              </p>
              {figure.detail && <p className="text-xs text-muted">{figure.detail}</p>}
            </li>
          ))}
        </ul>
      </section>
      {children}
      <section aria-labelledby={rankingHeadingId}>
        <h3 id={rankingHeadingId} className="text-base font-bold">
          Qui a le plus travaillé aujourd&apos;hui
        </h3>
        {view.rankingEmpty && <p className="mt-2 text-sm text-muted">{view.rankingEmpty}</p>}
        {view.ranking.length > 0 && (
          <ol className="mt-3 flex flex-col gap-2">
            {view.ranking.map((row) => (
              <li key={row.agentId} className="text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-bold">{row.name}</span>
                  <span className="shrink-0 font-bold">{row.percent} %</span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`Part de ${row.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={row.percent}
                  aria-valuetext={`${row.percent} % (${row.workText} de travail)`}
                  className="mt-1 h-3 overflow-hidden rounded-full border border-line-strong bg-night"
                >
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: `${row.percent}%` }}
                  />
                </div>
                <p className="mt-0.5 text-xs text-muted">{row.workText} de travail</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
