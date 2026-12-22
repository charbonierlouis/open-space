import type { ReactNode } from "react";
import { CheckIcon } from "@/shared/ui/icons";

/** Page pleine de liaison : sans carte sur téléphone, en carte à partir de 640 px. */
export function LinkPage({
  titleId,
  title,
  children,
}: {
  titleId: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-dvh flex-1 justify-center bg-night px-4 py-6 sm:items-center sm:py-10">
      <section
        aria-labelledby={titleId}
        className="flex w-full max-w-md flex-col gap-5 self-start text-ink sm:self-center sm:rounded-[18px] sm:border sm:border-line sm:bg-surface sm:p-8"
      >
        <p className="text-sm font-bold text-accent">Open Space</p>
        <h1 id={titleId} className="text-[28px] leading-[34px] font-bold">
          {title}
        </h1>
        {children}
      </section>
    </main>
  );
}

export type StatusTone = "ok" | "pending" | "problem";

/** État de la liaison : la forme de l'icône double la couleur. */
export function LinkStatus({ tone, message }: { tone: StatusTone; message: string }) {
  return (
    <p className="flex items-start gap-2.5 text-base font-bold">
      <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center">
        {tone === "ok" ? (
          <CheckIcon className="size-5 text-success" />
        ) : tone === "problem" ? (
          <span className="text-danger">⚠</span>
        ) : (
          <span className="size-2.5 rounded-full bg-warning motion-safe:animate-pulse" />
        )}
      </span>
      <span>{message}</span>
    </p>
  );
}
