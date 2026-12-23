import { PICTO_SIZE_PX, toScreen, type SceneView, type SinglePastille } from "./agent-bubble";
import { STANDING_HIP_Y } from "./break-trip";
import { SCREEN_SHARE_HEAD_CLEARANCE } from "./screen-share";

/** Un agent qui discute, là où il se tient (plan XZ de l'étage). */
export interface ChattingAgent {
  readonly agentId: string;
  readonly x: number;
  readonly z: number;
}

/** Discussion en cours entre deux agents debout (#249). */
export interface ChatSpot {
  readonly key: string;
  readonly agents: readonly [ChattingAgent, ChattingAgent];
}

/** Bulle d'icônes d'une discussion : le milieu de son bord bas. */
export interface ChatBubble {
  readonly key: string;
  readonly x: number;
  readonly z: number;
  readonly elevation: number;
}

export interface ChatLayout {
  /** Les pastilles ; celles des agents qui discutent d'abord : à rang égal, elles gardent leur place. */
  readonly pastilles: readonly SinglePastille[];
  readonly bubbles: readonly ChatBubble[];
}

/** Bas des pastilles de deux agents debout : juste au-dessus de leur tête. */
const STANDING_ELEVATION = STANDING_HIP_Y + SCREEN_SHARE_HEAD_CLEARANCE;
/** Écart (px) entre les pastilles et la bulle ; absorbe aussi les seuils de zoom et de cap. */
const GAP_PX = 8;
const CLEAR_PX = PICTO_SIZE_PX + GAP_PX;

/**
 * Pendant une discussion, les deux pastilles passent en Picto, côte à côte sans se toucher, et la bulle
 * « ••• » se place au-dessus d'elles. Les écarts sont en pixels : l'espace entre deux agents dépend du
 * zoom et du cap de la caméra, pas la taille des pastilles. Pastilles masquées (vue d'ensemble) : la
 * bulle reste juste au-dessus des têtes.
 */
export function layoutChats(
  items: readonly SinglePastille[],
  chats: readonly ChatSpot[],
  view: SceneView,
): ChatLayout {
  if (chats.length === 0) return { pastilles: items, bubbles: [] };
  const shown = new Map(items.map((item) => [item.bubble.agentId, item]));
  const pastilles: SinglePastille[] = [];
  const bubbles = chats.map(({ key, agents }): ChatBubble => {
    const [a, b] = agents.map((agent) => toScreen(agent, STANDING_ELEVATION, view)) as [
      ReturnType<typeof toScreen>,
      ReturnType<typeof toScreen>,
    ];
    const dx = b.x - a.x;
    const dy = Math.abs(b.y - a.y);
    const apart = dy >= CLEAR_PX ? 0 : Math.max(0, CLEAR_PX - Math.abs(dx)) / 2;
    const outward = ((dx < 0 ? -1 : 1) * apart) / view.zoom;
    let visible = false;
    agents.forEach((agent, index) => {
      const item = shown.get(agent.agentId);
      if (!item) return;
      visible = true;
      shown.delete(agent.agentId);
      const shift = index === 0 ? -outward : outward;
      pastilles.push({
        mode: "icon",
        bubble: {
          ...item.bubble,
          // Le long de l'horizontale de l'écran.
          position: {
            x: agent.x + shift * Math.cos(view.azimuth),
            z: agent.z - shift * Math.sin(view.azimuth),
          },
          elevation: STANDING_ELEVATION,
        },
      });
    });
    const x = (agents[0].x + agents[1].x) / 2;
    const z = (agents[0].z + agents[1].z) / 2;
    // Pixels à l'écran pour une unité de hauteur.
    const perUnit = toScreen({ x: 0, z: 0 }, 1, view).y;
    const lift = visible ? (dy / 2 + CLEAR_PX) / perUnit : 0;
    return { key, x, z, elevation: STANDING_ELEVATION + lift };
  });
  return { pastilles: [...pastilles, ...shown.values()], bubbles };
}
