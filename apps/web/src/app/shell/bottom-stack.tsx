import type { ReactNode } from "react";

/** Bandeaux puis caméra, au-dessus de la barre : l'un sous l'autre, côte à côte sur grand écran. */
export function BottomStack({ notices, camera }: { notices: ReactNode; camera: ReactNode }) {
  return (
    <div className="pointer-events-none fixed right-3 bottom-[10rem] left-3 z-30 flex flex-col items-end gap-3 lg:right-6 lg:bottom-[6.75rem] lg:left-auto lg:flex-row lg:items-end">
      <div className="flex w-full flex-col gap-3 sm:w-[22.5rem]">{notices}</div>
      <div className="pointer-events-auto">{camera}</div>
    </div>
  );
}
