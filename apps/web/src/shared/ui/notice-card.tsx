import type { ReactNode } from "react";
import { CheckIcon } from "./icons";

export type NoticeTone = "info" | "warning" | "danger" | "success";

const BORDER: Readonly<Record<NoticeTone, string>> = {
  info: "border-accent",
  warning: "border-warning",
  danger: "border-danger",
  success: "border-success",
};
const ICON: Readonly<Record<NoticeTone, string>> = {
  info: "text-accent",
  warning: "text-warning",
  danger: "text-danger",
  success: "text-success",
};

/**
 * Bandeau posé sur la scène (version, utilisation de Claude, arrivée d'un agent) : icône, message et
 * actions. La forme de l'icône double la couleur. La région vocale est à la charge de l'appelant.
 */
export function NoticeCard({
  tone,
  message,
  children,
}: {
  tone: NoticeTone;
  message: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={`pointer-events-auto flex w-full flex-col gap-3 rounded-2xl border bg-surface2 p-3.5 text-ink shadow-[0_8px_24px_rgba(0,0,0,0.5)] motion-safe:animate-sheet-up ${BORDER[tone]}`}
    >
      <p className="flex items-start gap-2.5 text-sm leading-5 font-bold">
        <span aria-hidden="true" className={`flex size-5 shrink-0 justify-center ${ICON[tone]}`}>
          {tone === "success" ? <CheckIcon className="size-5" /> : tone === "info" ? "ⓘ" : "⚠"}
        </span>
        {message}
      </p>
      {children && <div className="flex flex-wrap gap-2 pl-[1.875rem]">{children}</div>}
    </div>
  );
}
