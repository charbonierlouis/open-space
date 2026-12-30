import type { AgentActivity } from "@open-space/shared/domain";
import { placeCharacters } from "./characters";
import type { FloorPlan } from "./floor-plan";
import type { CeoStage } from "./ceo-stage";
import { projectedCellWidthPx } from "./room-label";
import { SCREEN_SHARE_HEAD_CLEARANCE } from "./screen-share";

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

/**
 * Rang d'affichage des pastilles (Figma, « Pastilles d'agent : quand elles s'affichent ») : une seule
 * par agent, le plus petit rang l'emporte.
 */
export const PASTILLE_RANK = {
  offline: 1,
  error: 2,
  permission: 3,
  question: 4,
  paused: 5,
  screen_share: 6,
  done: 7,
  task_assigned: 8,
  thinking: 9,
  reading: 9,
  editing: 9,
  command: 9,
  working: 10,
  replying: 11,
  to_review: 12,
  idle: 13,
} as const;

export type PastilleState = keyof typeof PASTILLE_RANK;

export interface PastilleContent {
  readonly state: PastilleState;
  readonly text: string;
}

const TEXT: Record<PastilleState, string> = {
  offline: "Ordinateur déconnecté",
  error: "Rencontre une erreur",
  permission: "Attend votre accord",
  question: "Vous pose une question",
  paused: "En pause · limite atteinte",
  screen_share: "Partage son écran · Voir",
  done: "Terminé",
  task_assigned: "Tâche confiée !",
  thinking: "Réfléchit…",
  reading: "Consulte des fichiers",
  editing: "Édite un fichier",
  command: "Lance une commande",
  working: "Travaille",
  replying: "Répond…",
  to_review: "Travail à relire",
  idle: "Disponible",
};

const content = (state: PastilleState, text: string = TEXT[state]): PastilleContent => ({
  state,
  text,
});

/**
 * Pastille de l'action courante ; `null` au repos. Le détail du bridge n'est repris que pour la lecture
 * et l'édition (un chemin de fichier), épuré et coupé. Les autres activités ont une phrase fixe : jamais
 * la commande d'un terminal ni un texte libre (ils peuvent contenir un secret).
 */
export function activityBubble(activity: AgentActivity, detail?: string): PastilleContent | null {
  const fromDetail = (state: "reading" | "editing"): PastilleContent =>
    content(state, detail === undefined ? TEXT[state] : describeFileAction(detail, TEXT[state]));
  switch (activity) {
    case "idle":
      return null;
    case "reading":
    case "editing":
      return fromDetail(activity);
    case "running_command":
      return content("command");
    case "waiting_permission":
      return content("permission");
    case "thinking":
    case "done":
    case "error":
      return content(activity);
  }
}

/** Ce que les tâches disent d'un agent, en dehors de son activité en direct. */
export interface AgentFlags {
  /** Une question attend la réponse de l'utilisateur (#261) : l'agent a la main levée. */
  readonly question?: true;
  /** Une tâche en cours. */
  readonly working?: true;
  /** L'agent rédige une réponse dans une discussion (#406) ; jamais enregistré. */
  readonly replying?: true;
  /** Un résultat attend la relecture. */
  readonly toReview?: true;
  /** Limite d'utilisation Claude atteinte et une tâche en attente. */
  readonly paused?: true;
  /** Tâche mise en pause par l'utilisateur (#423) : texte distinct de la limite d'utilisation. */
  readonly pausedByUser?: true;
}

export interface PastilleInput {
  /** L'ordinateur qui exécute les agents n'est plus relié. */
  readonly offline: boolean;
  readonly sharing: boolean;
  readonly live?: AgentLiveState;
  readonly flags?: AgentFlags;
  /** Le CEO seulement : ce qu'il fait dans son bureau (#89). */
  readonly ceoStage?: CeoStage["mode"];
}

/** La pastille d'un agent : parmi les états vrais, celui de plus petit rang. */
export function pastilleContent(input: PastilleInput): PastilleContent {
  if (input.offline) return content("offline");
  const activity = input.live ? activityBubble(input.live.activity, input.live.detail) : null;
  const candidates: (PastilleContent | null | false | undefined)[] = [
    input.ceoStage === "delegating" && content("task_assigned"),
    // Avant la scène du CEO : à rang égal, une action précise l'emporte sur « Réfléchit… ».
    activity,
    input.ceoStage === "thinking" && content("thinking"),
    input.flags?.question && content("question"),
    input.flags?.pausedByUser && content("paused", "En pause"),
    input.flags?.paused && content("paused"),
    input.sharing && content("screen_share"),
    input.flags?.working && content("working"),
    input.flags?.replying && content("replying"),
    input.flags?.toReview && content("to_review"),
  ];
  return candidates.reduce<PastilleContent>(
    (best, next) => (next && PASTILLE_RANK[next.state] < PASTILLE_RANK[best.state] ? next : best),
    content("idle"),
  );
}

/** La pastille d'un agent de la scène, au-dessus de sa tête. */
export interface AgentBubble extends PastilleContent {
  readonly agentId: string;
  readonly officeId: string | null;
  readonly name: string;
  /** À l'aplomb de l'agent assis, au sol (plan XZ de l'étage). */
  readonly position: { readonly x: number; readonly z: number };
  /** Bas de la pastille, juste au-dessus de la tête. */
  readonly elevation: number;
}

export interface SceneStatus {
  readonly offline?: boolean;
  readonly flags?: Readonly<Record<string, AgentFlags | undefined>>;
  readonly ceoStage?: CeoStage["mode"];
}

/** Longueur maximale du prénom dessiné sur une pastille, ellipse comprise. */
const NAME_MAX_CHARS = 24;

/** Exactement une pastille par agent assis, CEO compris. */
export function agentBubbles(
  plan: FloorPlan,
  live: Readonly<Record<string, AgentLiveState | undefined>>,
  status: SceneStatus = {},
): AgentBubble[] {
  return plan.rooms.flatMap((room) => {
    const occupants = new Map(
      room.workstations.flatMap((station) =>
        station.occupant ? [[station.occupant.id, station.occupant] as const] : [],
      ),
    );
    return placeCharacters(room.workstations).map((character): AgentBubble => {
      const occupant = occupants.get(character.agentId);
      return {
        ...pastilleContent({
          offline: status.offline ?? false,
          sharing: occupant?.sharingScreen ?? false,
          live: live[character.agentId],
          flags: status.flags?.[character.agentId],
          ...(character.ceo ? { ceoStage: status.ceoStage } : {}),
        }),
        agentId: character.agentId,
        officeId: room.officeId,
        name: shortenMiddle(occupant?.name ?? "Agent", NAME_MAX_CHARS),
        position: { x: character.pivot.x, z: character.pivot.z },
        elevation: character.pivot.y + SCREEN_SHARE_HEAD_CLEARANCE,
      };
    });
  });
}

/** Hauteurs à l'écran (px) des deux formats du Figma, et zone cliquable minimale. */
export const PASTILLE_HEIGHT_PX = 48;
export const PICTO_SIZE_PX = 32;
export const MIN_HIT_PX = 44;

/** Largeur estimée (px, à l'écran) d'une pastille « Complet » : marges, pictogramme et la plus longue des deux lignes. */
export function estimatePastilleWidthPx(bubble: Pick<AgentBubble, "name" | "text">): number {
  return 48 + Math.ceil(Math.max([...bubble.name].length * 9, [...bubble.text].length * 6.5));
}

/** Une pastille complète tient quand deux d'entre elles peuvent se partager la largeur d'une cellule. */
const BUBBLES_PER_CELL_WIDTH = 2;
/**
 * Largeur de référence (la plus longue phrase fixe) : le même seuil pour tous les agents. Avec la largeur
 * de chacun, « Terminé » resterait complet quand « Attend votre accord » serait déjà réduit.
 */
const REFERENCE_WIDTH_PX = estimatePastilleWidthPx({ name: "", text: TEXT.screen_share });
/** Largeur projetée (px) d'une cellule sous laquelle les pictos s'empilent : ils sont regroupés par pièce. */
export const MIN_ICON_CELL_PX = 90;

export type PastilleMode = "full" | "icon" | "grouped" | "hidden";

/**
 * « Complet » dans la pièce ciblée ou de près, « Picto » en vue d'ensemble, regroupée par pièce sur un
 * petit écran. En vue d'ensemble, un agent disponible n'a pas de picto (« facultatif » au Figma).
 */
export function bubbleMode(
  bubble: Pick<AgentBubble, "state">,
  view: { readonly focused: boolean; readonly zoom: number },
): PastilleMode {
  if (view.focused) return "full";
  const cell = projectedCellWidthPx(view.zoom);
  if (cell >= BUBBLES_PER_CELL_WIDTH * REFERENCE_WIDTH_PX) return "full";
  if (bubble.state === "idle") return "hidden";
  return cell >= MIN_ICON_CELL_PX ? "icon" : "grouped";
}

export interface SinglePastille {
  readonly bubble: AgentBubble;
  readonly mode: "full" | "icon";
}

/** Inclinaison de la caméra isométrique par rapport à la verticale. */
const CAMERA_POLAR = Math.acos(1 / Math.sqrt(3));
/** Vue de la scène : zoom en pixels par unité (caméra orthographique) et cap. */
export interface SceneView {
  readonly zoom: number;
  readonly azimuth: number;
}

/** Point de la scène à l'écran (px), à une translation près : `x` vers la droite, `y` vers le haut. */
export function toScreen(
  { x, z }: { readonly x: number; readonly z: number },
  elevation: number,
  { zoom, azimuth }: SceneView,
): { x: number; y: number } {
  const sin = Math.sin(azimuth);
  const cos = Math.cos(azimuth);
  const depth = x * sin + z * cos;
  return {
    x: (x * cos - z * sin) * zoom,
    y: (elevation * Math.sin(CAMERA_POLAR) - depth * Math.cos(CAMERA_POLAR)) * zoom,
  };
}

/** Pas (px) de la grille de recherche des recouvrements. */
const GRID_PX = 256;

interface Box {
  readonly left: number;
  readonly right: number;
  readonly bottom: number;
}

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && Math.abs(a.bottom - b.bottom) < PASTILLE_HEIGHT_PX;

/** Cases de la grille touchées par un rectangle. */
function gridKeys(box: Box): string[] {
  const keys: string[] = [];
  const top = box.bottom + PASTILLE_HEIGHT_PX;
  for (let i = Math.floor(box.left / GRID_PX); i <= Math.floor(box.right / GRID_PX); i++) {
    for (let j = Math.floor(box.bottom / GRID_PX); j <= Math.floor(top / GRID_PX); j++) {
      keys.push(`${i},${j}`);
    }
  }
  return keys;
}

/**
 * « Deux pastilles qui se chevauchent : la plus prioritaire passe devant en Complet, l'autre se réduit
 * en Picto. » Les rectangles sont calculés à l'écran (caméra orthographique : zoom en pixels par unité,
 * `azimuth` de la vue). Grille de recherche : le coût reste proportionnel au nombre de pastilles.
 */
export function resolveOverlaps(
  items: readonly SinglePastille[],
  view: SceneView,
): SinglePastille[] {
  const grid = new Map<string, Box[]>();
  const resolved = [...items];
  const byPriority = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => PASTILLE_RANK[a.item.bubble.state] - PASTILLE_RANK[b.item.bubble.state]);
  for (const { item, index } of byPriority) {
    const { position, elevation } = item.bubble;
    const { x, y: bottom } = toScreen(position, elevation, view);
    const boxOf = (width: number): Box => ({ left: x - width / 2, right: x + width / 2, bottom });
    let box = boxOf(item.mode === "full" ? estimatePastilleWidthPx(item.bubble) : PICTO_SIZE_PX);
    if (
      item.mode === "full" &&
      gridKeys(box).some((key) => grid.get(key)?.some((other) => overlaps(box, other)))
    ) {
      resolved[index] = { bubble: item.bubble, mode: "icon" };
      box = boxOf(PICTO_SIZE_PX);
    }
    // Un Picto garde sa place : une pastille moins prioritaire ne doit pas se dessiner par-dessus.
    for (const key of gridKeys(box)) grid.set(key, [...(grid.get(key) ?? []), box]);
  }
  return resolved;
}

/** Badge d'une pièce : le résumé de ses pastilles quand elles ne tiennent pas une à une. */
export interface RoomBadge {
  readonly officeId: string | null;
  /** Nombre d'agents de la pièce regroupés. */
  readonly count: number;
  /** État le plus prioritaire de la pièce. */
  readonly state: PastilleState;
  readonly position: { readonly x: number; readonly z: number };
  readonly elevation: number;
}

/** Un badge par pièce, à l'état de plus petit rang parmi ses agents. */
export function groupBubblesByRoom(bubbles: readonly AgentBubble[]): RoomBadge[] {
  const rooms = new Map<string | null, AgentBubble[]>();
  for (const bubble of bubbles) {
    const room = rooms.get(bubble.officeId);
    if (room) room.push(bubble);
    else rooms.set(bubble.officeId, [bubble]);
  }
  return [...rooms].map(([officeId, members]) => {
    const top = members.reduce((best, next) =>
      PASTILLE_RANK[next.state] < PASTILLE_RANK[best.state] ? next : best,
    );
    const count = members.length;
    return {
      officeId,
      count,
      state: top.state,
      position: {
        x: members.reduce((sum, b) => sum + b.position.x, 0) / count,
        z: members.reduce((sum, b) => sum + b.position.z, 0) / count,
      },
      elevation: Math.max(...members.map((b) => b.elevation)),
    };
  });
}
