import type { ReactNode } from "react";

/**
 * Bandeaux puis caméra, au-dessus de la barre : l'un sous l'autre, côte à côte sur grand écran.
 * Discussion avec le CEO ouverte, le bloc se range à sa gauche (marge de la discussion, sa largeur et
 * un espace) ; sous 640 px elle couvre tout l'écran.
 */
export function BottomStack({
  chatOpen,
  notices,
  camera,
}: {
  chatOpen: boolean;
  notices: ReactNode;
  camera: ReactNode;
}) {
  const right = chatOpen ? "right-3 sm:right-[26.25rem]" : "right-3 lg:right-6";
  return (
    <div
      className={`pointer-events-none fixed bottom-[10rem] left-3 z-30 flex flex-col items-end gap-3 lg:bottom-[6.75rem] lg:left-auto lg:flex-row lg:items-end ${right}`}
    >
      <div className="flex w-full min-w-0 flex-col gap-3 sm:w-[22.5rem] sm:max-w-full">
        {notices}
      </div>
      <div className="pointer-events-auto">{camera}</div>
    </div>
  );
}
