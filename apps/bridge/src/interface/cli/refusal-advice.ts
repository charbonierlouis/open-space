import type { OutdatedSide } from "@open-space/shared/domain";

/** Marche à suivre affichée dans la console du bridge (ligne de commande) quand une connexion est refusée. */
export function refusalAdvice(outdated: OutdatedSide): string {
  return outdated === "bridge"
    ? "Ce bridge est trop ancien : git pull && pnpm install, puis relancez pnpm dev"
    : "Rechargez la page d'Open Space";
}
