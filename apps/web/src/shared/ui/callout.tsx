import type { ReactNode } from "react";
import { CheckIcon } from "./icons";
import type { NoticeTone } from "./notice-card";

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
 * Encadré « Nuit néon » dans une fenêtre : icône, titre, texte et actions. La forme de l'icône
 * double la couleur. Le rôle (`alert`, `status`) est choisi par l'appelant.
 */
export function Callout({
  tone,
  title,
  role,
  testId,
  children,
}: {
  tone: NoticeTone;
  title: string;
  role?: "alert" | "status";
  testId?: string;
  children?: ReactNode;
}) {
  return (
    <div
      role={role}
      data-testid={testId}
      className={`flex gap-3 rounded-xl border bg-surface2 p-4 text-ink ${BORDER[tone]}`}
    >
      <span aria-hidden="true" className={`flex size-5 shrink-0 justify-center ${ICON[tone]}`}>
        {tone === "success" ? <CheckIcon className="size-5" /> : tone === "info" ? "ⓘ" : "⚠"}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-sm leading-5 font-bold">{title}</p>
        {children}
      </div>
    </div>
  );
}
