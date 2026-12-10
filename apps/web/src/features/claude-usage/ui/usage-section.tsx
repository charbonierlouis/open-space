import type { PanelUsageView, UsageRow } from "./usage-view";

const FILL = {
  normal: "bg-[#4F46E5]",
  near_limit: "bg-[#D97706]",
  limit_reached: "bg-[#DC2626]",
} as const;

function Row({ row }: { row: UsageRow }) {
  return (
    <li className="rounded-2xl border border-[#E4E1DA] bg-[#FAF9F6] p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm font-bold">{row.title}</span>
        <span className="text-sm font-bold">{row.valueText}</span>
      </div>
      {row.barPercent !== null && (
        <div
          role="progressbar"
          aria-label={`Utilisation : ${row.title.toLowerCase()}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={row.barPercent}
          aria-valuetext={`${row.barPercent} %`}
          className="mt-2 h-2 overflow-hidden rounded-full bg-[#E4E1DA]"
        >
          <div
            className={`h-full rounded-full ${FILL[row.level]}`}
            style={{ width: `${row.barPercent}%` }}
          />
        </div>
      )}
      {row.resetText && <p className="mt-2 text-xs text-[#55546A]">{row.resetText}</p>}
    </li>
  );
}

/** Section « Utilisation de Claude » de « Ma journée » : session, semaine, ou la raison de leur absence. */
export function UsageSection({ view, headingId }: { view: PanelUsageView; headingId: string }) {
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="text-base font-bold">
        Utilisation de Claude
      </h3>
      {view.notice && <p className="mt-2 text-sm text-[#55546A]">{view.notice}</p>}
      {view.rows.length > 0 && (
        <ul className="mt-3 flex flex-col gap-3">
          {view.rows.map((row) => (
            <Row key={row.id} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}
