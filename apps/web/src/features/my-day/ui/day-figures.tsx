import type { DayPanelView } from "./day-view";

/**
 * Trois chiffres de la journée et « Qui a le plus travaillé aujourd'hui » (part de chaque agent).
 * Présentation seule : les valeurs viennent de `dayPanelView`.
 */
export function DayFigures({
  view,
  figuresHeadingId,
  rankingHeadingId,
}: {
  view: DayPanelView;
  figuresHeadingId: string;
  rankingHeadingId: string;
}) {
  return (
    <>
      <section aria-labelledby={figuresHeadingId}>
        <h3 id={figuresHeadingId} className="sr-only">
          Chiffres du jour
        </h3>
        <ul className="grid grid-cols-3 gap-3 max-sm:grid-cols-1">
          {view.figures.map((figure) => (
            <li
              key={figure.id}
              className="rounded-2xl border border-[#E4E1DA] bg-[#FAF9F6] p-4 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3"
            >
              <p className="text-xs font-bold text-[#55546A]">{figure.label}</p>
              <p className="text-2xl font-bold max-sm:order-last">{figure.value}</p>
              {figure.detail && <p className="text-xs text-[#55546A]">{figure.detail}</p>}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby={rankingHeadingId}>
        <h3 id={rankingHeadingId} className="text-base font-bold">
          Qui a le plus travaillé aujourd&apos;hui
        </h3>
        {view.rankingEmpty && <p className="mt-2 text-sm text-[#55546A]">{view.rankingEmpty}</p>}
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
                  className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E1DA]"
                >
                  <div
                    className="h-full rounded-full bg-[#4F46E5]"
                    style={{ width: `${row.percent}%` }}
                  />
                </div>
                <p className="mt-0.5 text-xs text-[#55546A]">{row.workText} de travail</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
