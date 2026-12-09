import type { AgentActivity } from "@open-space/shared/domain";
import { placeCharacters } from "./characters";
import type { FloorPlan } from "./floor-plan";
import { ACTION_LABEL_SCALE, estimateLabelWidthPx, projectedCellWidthPx } from "./room-label";
import { SCREEN_SHARE_HEAD_CLEARANCE, SCREEN_SHARE_LABEL } from "./screen-share";

/** Ce que la scène sait de l'activité en direct d'un agent : l'activité et sa phrase d'outil (#56). */
export interface AgentLiveState {
  readonly activity: AgentActivity;
  /** Phrase courte du bridge (« Édite src/app.ts ») : texte libre, jamais interprété. */
  readonly detail?: string;
}

/** Longueur maximale (caractères) du texte d'une bulle d'activité, ellipse comprise. */
export const BUBBLE_MAX_CHARS = 30;

/**
 * Coupe au milieu, par caractères entiers (jamais un emoji tronqué) : le début dit l'action, la fin
 * garde le nom du fichier.
 */
export function shortenMiddle(text: string, max: number): string {
  const chars = [...text];
  if (chars.length <= max) return text;
  const keep = max - 1;
  const head = Math.ceil(keep / 3);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - (keep - head)).join("")}`;
}

/** Texte brut sur une ligne : retours à la ligne et caractères de contrôle ou de format écartés. */
function cleaned(raw: string): string {
  return raw
    .replace(/\s/gu, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/ +/g, " ")
    .trim();
}

/** Ton de la bulle : `attention` (accord demandé), `error`, `success` (terminé), sinon `neutral`. */
export type BubbleTone = "neutral" | "attention" | "error" | "success";

export interface ActivityBubbleContent {
  readonly icon: string;
  readonly text: string;
  readonly tone: BubbleTone;
}

/**
 * Bulle de l'action courante ; `null` au repos. Le détail du bridge n'est repris que pour la lecture et
 * l'édition (un chemin de fichier), épuré et coupé. Les autres activités ont une phrase fixe : jamais la
 * commande d'un terminal ni un texte libre (ils peuvent contenir un secret).
 */
export function activityBubble(
  activity: AgentActivity,
  detail?: string,
): ActivityBubbleContent | null {
  const fromDetail = (fallback: string): string => {
    const text = detail === undefined ? "" : cleaned(detail);
    return text === "" ? fallback : shortenMiddle(text, BUBBLE_MAX_CHARS);
  };
  switch (activity) {
    case "idle":
      return null;
    case "thinking":
      return { icon: "💭", text: "Réfléchit…", tone: "neutral" };
    case "reading":
      return { icon: "📂", text: fromDetail("Consulte des fichiers"), tone: "neutral" };
    case "editing":
      return { icon: "⌨️", text: fromDetail("Édite un fichier"), tone: "neutral" };
    case "running_command":
      return { icon: "💻", text: "Lance une commande", tone: "neutral" };
    case "waiting_permission":
      return { icon: "✋", text: "Attend votre accord", tone: "attention" };
    case "done":
      return { icon: "✅", text: "Terminé", tone: "success" };
    case "error":
      return { icon: "⚠️", text: "Rencontre une erreur", tone: "error" };
  }
}

/** Libellé dessiné : le picto puis la phrase. */
export const bubbleLabel = (content: Pick<ActivityBubbleContent, "icon" | "text">): string =>
  `${content.icon} ${content.text}`;

/** Une bulle au-dessus de la tête d'un agent : l'indicateur d'écran partagé (#121) ou son activité. */
export interface AgentBubble {
  readonly agentId: string;
  readonly officeId: string | null;
  readonly kind: "screen-share" | "activity";
  readonly icon: string;
  readonly text: string;
  /** Picto et phrase, tels que dessinés en mode complet. */
  readonly label: string;
  readonly tone: BubbleTone;
  /** À l'aplomb de l'agent assis, au sol (plan XZ de l'étage). */
  readonly position: { readonly x: number; readonly z: number };
  /** Hauteur de la bulle, juste au-dessus de la tête. */
  readonly elevation: number;
}

/**
 * Les bulles à afficher : au plus une par agent. Priorité : une demande d'accord (l'utilisateur doit
 * agir) > l'indicateur d'écran partagé (déjà cliquable vers la vue en direct) > l'activité courante.
 * Pas de bulle pour un agent au repos sans écran partagé, ni pour le CEO (sa bulle est celle de sa
 * scène, #89).
 */
export function agentBubbles(
  plan: FloorPlan,
  live: Readonly<Record<string, AgentLiveState | undefined>>,
): AgentBubble[] {
  return plan.rooms.flatMap((room) => {
    const sharing = new Set(
      room.workstations.flatMap((station) =>
        station.occupant?.sharingScreen ? [station.occupant.id] : [],
      ),
    );
    return placeCharacters(room.workstations).flatMap((character): AgentBubble[] => {
      if (character.ceo) return [];
      const state = live[character.agentId];
      const where = {
        agentId: character.agentId,
        officeId: room.officeId,
        position: { x: character.pivot.x, z: character.pivot.z },
        elevation: character.pivot.y + SCREEN_SHARE_HEAD_CLEARANCE,
      };
      const needsUser = state?.activity === "waiting_permission";
      if (sharing.has(character.agentId) && !needsUser) {
        return [
          {
            ...where,
            kind: "screen-share",
            icon: "🖥",
            text: "Partage son écran",
            label: SCREEN_SHARE_LABEL,
            tone: "neutral",
          },
        ];
      }
      const content = state ? activityBubble(state.activity, state.detail) : null;
      if (!content) return [];
      return [{ ...where, kind: "activity", ...content, label: bubbleLabel(content) }];
    });
  });
}

/** Une bulle d'activité tient en texte quand deux d'entre elles peuvent se partager la largeur d'une cellule. */
const BUBBLES_PER_CELL_WIDTH = 2;
/** Largeur projetée (px) d'une cellule sous laquelle les pictos s'empilent : ceux sans enjeu sont masqués. */
export const MIN_ICON_CELL_PX = 90;

/**
 * Bulle lisible en entier (`full`), réduite à son picto (`icon`) ou masquée (`hidden`). Vue d'ensemble :
 * le picto seul, pour que vingt agents au travail ne couvrent pas l'étage ; sur un très petit écran
 * (cellule projetée sous `MIN_ICON_CELL_PX`) les pictos se chevaucheraient : seuls restent ceux qui
 * demandent l'utilisateur (accord, erreur). Texte complet dans la pièce ciblée ou quand le zoom lui
 * laisse la place. L'indicateur d'écran partagé (#121) reste toujours complet.
 */
export function bubbleMode(
  bubble: Pick<AgentBubble, "kind" | "label" | "tone">,
  view: { readonly focused: boolean; readonly zoom: number },
): "full" | "icon" | "hidden" {
  if (bubble.kind === "screen-share" || view.focused) return "full";
  const cell = projectedCellWidthPx(view.zoom);
  const width = estimateLabelWidthPx(bubble.label) * ACTION_LABEL_SCALE;
  if (cell >= BUBBLES_PER_CELL_WIDTH * width) return "full";
  if (cell >= MIN_ICON_CELL_PX) return "icon";
  return bubble.tone === "attention" || bubble.tone === "error" ? "icon" : "hidden";
}
