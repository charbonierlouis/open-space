"use client";

import { useEffect, useMemo, useState } from "react";
import type { Id } from "@open-space/shared/domain";
import { chatDirectory } from "@/features/organisation/ui/ceo-chat-directory";
import { CeoChatWindow } from "@/features/organisation/ui/ceo-chat-window";
import { useOrganisation } from "@/features/organisation/ui/organisation-provider";
import { useCeoChat } from "../ceo-chat-provider";

/** L'heure sert à écrire « 14:05 » ou « 11 déc. 14:05 » : une minute de retard n'a aucune conséquence. */
const CLOCK_REFRESH_MS = 60_000;

/**
 * La fenêtre de discussion avec le CEO, branchée sur son cas d'usage et sur l'organisation (noms des
 * bureaux et des agents). Elle se monte à l'ouverture et se démonte à la fermeture.
 */
export function CeoChatHost({
  minimized,
  onToggleMinimized,
  onClose,
  onOpenTask,
  returnFocus,
  rightOffset,
}: {
  minimized: boolean;
  onToggleMinimized: () => void;
  onClose: () => void;
  onOpenTask: (taskId: Id) => void;
  returnFocus: () => HTMLElement | null;
  rightOffset?: number;
}) {
  const { state, actions } = useCeoChat();
  const { offices, agentsByOffice } = useOrganisation();
  const directory = useMemo(
    () => chatDirectory(offices, agentsByOffice),
    [offices, agentsByOffice],
  );
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  const [timeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);

  return (
    <CeoChatWindow
      state={state}
      actions={actions}
      directory={directory}
      now={now}
      timeZone={timeZone}
      minimized={minimized}
      onToggleMinimized={onToggleMinimized}
      onClose={onClose}
      onOpenTask={onOpenTask}
      returnFocus={returnFocus}
      {...(rightOffset !== undefined && { rightOffset })}
    />
  );
}
