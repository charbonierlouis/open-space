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

const SEGMENTER = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Graphèmes d'un texte composé (NFC) : un accent décomposé ou un emoji à plusieurs points de code compte pour un. */
const graphemes = (text: string): string[] =>
  Array.from(SEGMENTER.segment(text.normalize("NFC")), (part) => part.segment);

/**
 * Coupe au milieu, par graphèmes entiers (jamais un accent, un emoji ou une famille 👨‍👩‍👧 tronqué) après
 * normalisation NFC : le début dit l'action, la fin garde le nom du fichier. Dernier recours pour un
 * texte qui n'est pas un chemin ; les chemins passent d'abord par `shortenPath`.
 */
export function shortenMiddle(text: string, max: number): string {
  const chars = graphemes(text);
  if (chars.length <= max) return chars.join("");
  const keep = max - 1;
  const head = Math.ceil(keep / 3);
  return `${chars.slice(0, head).join("")}…${chars.slice(chars.length - (keep - head)).join("")}`;
}

/** Texte brut sur une ligne : retours à la ligne et caractères de contrôle ou de format écartés. */
function cleaned(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/\s/gu, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/ +/g, " ")
    .trim();
}

/** Dossier personnel d'un système (`/Users/x`, `/home/x`, `C:/Users/x`) : le nom de l'utilisateur n'est jamais affiché. */
const HOME_PREFIX = /^(?:[A-Za-z]:)?\/(?:Users|home)\/[^/]+(?:\/|$)/;

/**
 * Fin d'un chemin : dossier parent et fichier (« …/src/app.ts »), séparateurs `/` ou `\`. Un chemin sous le
 * dossier personnel devient « ~/… » (sans le nom d'utilisateur). Un chemin de deux niveaux ou moins reste
 * entier ; une cible qui n'est pas un chemin (nom de fichier) est rendue telle quelle.
 */
export function shortenPath(target: string): string {
  const path = target.replaceAll("\\", "/");
  let root = "";
  let rest = path;
  const home = HOME_PREFIX.exec(path);
  if (home) {
    root = "~/";
    rest = path.slice(home[0].length);
  } else if (path === "~" || path.startsWith("~/")) {
    root = "~/";
    rest = path.slice(2);
  } else if (/^[A-Za-z]:\//.test(path)) {
    root = path.slice(0, 3);
    rest = path.slice(3);
  } else if (path.startsWith("/")) {
    root = "/";
    rest = path.slice(1);
  }
  const segments = rest.split("/").filter((segment) => segment !== "");
  if (segments.length === 0) return root === "~/" ? "~" : root || path;
  if (segments.length <= 2) return `${root}${segments.join("/")}`;
  return `…/${segments.slice(-2).join("/")}`;
}

/** Action de lecture ou d'édition : verbe du bridge + cible raccourcie ; une recherche ne montre jamais son motif. */
function describeFileAction(detail: string, fallback: string): string {
  const text = cleaned(detail);
  if (text === "") return fallback;
  const space = text.indexOf(" ");
  const verb = space === -1 ? text : text.slice(0, space);
  if (verb === "Cherche") return "Cherche dans le code";
  const target = space === -1 ? "" : text.slice(space + 1);
  const shown = target === "" ? verb : `${verb} ${shortenPath(target)}`;
  return shortenMiddle(shown, BUBBLE_MAX_CHARS);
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
  const fromDetail = (fallback: string): string =>
    detail === undefined ? fallback : describeFileAction(detail, fallback);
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
/** Largeur projetée (px) d'une cellule sous laquelle les pictos s'empilent : ils sont regroupés par pièce. */
export const MIN_ICON_CELL_PX = 90;

/**
 * Bulle lisible en entier (`full`), réduite à son picto (`icon`) ou regroupée avec celles de sa pièce
 * (`grouped`, voir `groupBubblesByRoom`). Vue d'ensemble : le picto seul, pour que vingt agents au travail
 * ne couvrent pas l'étage ; sur un très petit écran (cellule projetée sous `MIN_ICON_CELL_PX`) les pictos
 * se chevaucheraient : un badge par pièce. Texte complet dans la pièce ciblée ou quand le zoom lui laisse
 * la place. L'indicateur d'écran partagé (#121) reste toujours complet.
 */
export function bubbleMode(
  bubble: Pick<AgentBubble, "kind" | "label" | "tone">,
  view: { readonly focused: boolean; readonly zoom: number },
): "full" | "icon" | "grouped" {
  if (bubble.kind === "screen-share" || view.focused) return "full";
  const cell = projectedCellWidthPx(view.zoom);
  const width = estimateLabelWidthPx(bubble.label) * ACTION_LABEL_SCALE;
  if (cell >= BUBBLES_PER_CELL_WIDTH * width) return "full";
  return cell >= MIN_ICON_CELL_PX ? "icon" : "grouped";
}

/** Badge d'une pièce : le résumé de ses bulles quand elles ne tiennent pas une à une. */
export interface RoomBadge {
  readonly officeId: string | null;
  /** Nombre d'agents de la pièce qui ont une bulle. */
  readonly count: number;
  readonly icon: string;
  readonly tone: BubbleTone;
  /** Picto seul pour un agent, picto et nombre au-delà. */
  readonly label: string;
  readonly position: { readonly x: number; readonly z: number };
  readonly elevation: number;
}

const TONE_PRIORITY: Record<BubbleTone, number> = {
  neutral: 0,
  success: 1,
  attention: 2,
  error: 3,
};

/** Un badge par pièce ; son picto et son ton sont ceux de l'urgence la plus haute (erreur, accord, fin, travail). */
export function groupBubblesByRoom(bubbles: readonly AgentBubble[]): RoomBadge[] {
  const rooms = new Map<string | null, AgentBubble[]>();
  for (const bubble of bubbles) {
    const room = rooms.get(bubble.officeId);
    if (room) room.push(bubble);
    else rooms.set(bubble.officeId, [bubble]);
  }
  return [...rooms].map(([officeId, members]) => {
    const top = members.reduce((best, next) =>
      TONE_PRIORITY[next.tone] > TONE_PRIORITY[best.tone] ? next : best,
    );
    const count = members.length;
    return {
      officeId,
      count,
      icon: top.icon,
      tone: top.tone,
      label: count > 1 ? `${top.icon} ${count}` : top.icon,
      position: {
        x: members.reduce((sum, b) => sum + b.position.x, 0) / count,
        z: members.reduce((sum, b) => sum + b.position.z, 0) / count,
      },
      elevation: Math.max(...members.map((b) => b.elevation)),
    };
  });
}
