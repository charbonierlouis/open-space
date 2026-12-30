import { CanvasTexture, SRGBColorSpace, SpriteMaterial } from "three";
import { PASTILLE_HEIGHT_PX, PICTO_SIZE_PX, type PastilleState } from "../domain/agent-bubble";

/**
 * Dessin des pastilles d'agent (composant Figma « Pastille d'agent », 54:629) dans un canvas 2D : jamais
 * du HTML, le prénom et le nom de fichier restent du texte brut.
 */

/** Couleurs du design system (mêmes valeurs que `globals.css` pour celles qui y sont). */
const SURFACE = "#121826";
const NIGHT = "#0a0e17";
const INK = "#eef2fa";
const MUTED = "#97a3bd";
const SUCCESS = "#5be08f";
const ACCENT = "#3de8d0";

interface Look {
  readonly icon: string;
  readonly fill: string;
  readonly border: string;
  readonly text: string;
  readonly dashed?: true;
}

const outlined = (icon: string, border: string): Look => ({
  icon,
  fill: SURFACE,
  border,
  text: INK,
});
/** États qui réclament l'utilisateur : pleins, cerclés de nuit. */
const filled = (icon: string, fill: string, text: string): Look => ({
  icon,
  fill,
  border: NIGHT,
  text,
});

const LOOKS: Record<PastilleState, Look> = {
  offline: { ...outlined("hors-ligne", MUTED), dashed: true },
  error: filled("erreur", "#ff7a88", "#240508"),
  permission: filled("accord", "#ffc457", "#1a1000"),
  question: filled("question", "#ffc457", "#1a1000"),
  paused: outlined("pause", MUTED),
  screen_share: outlined("ecran", "#8b7cff"),
  done: outlined("termine", ACCENT),
  task_assigned: outlined("tache-confiee", ACCENT),
  thinking: outlined("reflechit", SUCCESS),
  reading: outlined("consulte", SUCCESS),
  editing: outlined("edite", SUCCESS),
  command: outlined("commande", SUCCESS),
  working: outlined("travaille", SUCCESS),
  replying: outlined("repond", MUTED),
  to_review: outlined("revue", "#ff7ab6"),
  idle: outlined("disponible", MUTED),
};

export interface PastilleAssets {
  readonly icons: ReadonlyMap<string, HTMLImageElement>;
  readonly font: string;
}

function loadIcon(name: string): Promise<[string, HTMLImageElement] | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve([name, image]);
    // Un pictogramme manquant n'empêche pas la pastille : son texte suffit.
    image.onerror = () => resolve(null);
    image.src = `/pastilles/${name}.svg`;
  });
}

let assets: Promise<PastilleAssets> | null = null;

/** Pictogrammes et police, chargés une seule fois pour toute la scène. */
export function loadPastilleAssets(): Promise<PastilleAssets> {
  assets ??= (async () => {
    const family =
      getComputedStyle(document.documentElement).getPropertyValue("--font-grotesk").trim() ||
      "system-ui";
    const font = `${family}, system-ui, sans-serif`;
    const [icons] = await Promise.all([
      Promise.all(Object.values(LOOKS).map((look) => loadIcon(look.icon))),
      Promise.all([500, 700].map((weight) => document.fonts.load(`${weight} 12px ${font}`))).catch(
        () => undefined,
      ),
    ]);
    return { icons: new Map(icons.filter((entry) => entry !== null)), font };
  })();
  return assets;
}

/** Définition de la texture : deux pixels par pixel d'écran. */
const RESOLUTION = 2;

export interface PastilleSpec {
  readonly state: PastilleState;
  /** Absent : format « Picto ». */
  readonly lines?: { readonly name: string; readonly text: string };
  /** Badge d'une pièce : nombre d'agents, à côté du pictogramme. */
  readonly count?: number;
}

export interface PastilleTexture {
  readonly texture: CanvasTexture;
  readonly material: SpriteMaterial;
  readonly width: number;
  readonly height: number;
}

/** `null` sans contexte 2D. */
export function drawPastille(
  spec: PastilleSpec,
  { icons, font }: PastilleAssets,
): PastilleTexture | null {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return null;
  const look = LOOKS[spec.state];
  const nameFont = `700 15px ${font}`;
  const textFont = `500 12px ${font}`;
  const badge = spec.count === undefined ? null : String(spec.count);
  const height = spec.lines ? PASTILLE_HEIGHT_PX : PICTO_SIZE_PX;
  let width: number = PICTO_SIZE_PX;
  if (spec.lines) {
    context.font = nameFont;
    const nameWidth = context.measureText(spec.lines.name).width;
    context.font = textFont;
    width = Math.ceil(48 + Math.max(nameWidth, context.measureText(spec.lines.text).width));
  } else if (badge) {
    context.font = nameFont;
    width = Math.ceil(40 + context.measureText(badge).width);
  }
  canvas.width = width * RESOLUTION;
  canvas.height = height * RESOLUTION;
  context.scale(RESOLUTION, RESOLUTION);

  const border = look.fill === SURFACE ? 1.5 : 2;
  context.beginPath();
  context.roundRect(
    border / 2,
    border / 2,
    width - border,
    height - border,
    spec.lines ? 12 : height / 2,
  );
  context.fillStyle = look.fill;
  context.fill();
  context.lineWidth = border;
  context.strokeStyle = look.border;
  if (look.dashed) context.setLineDash([4, 3]);
  context.stroke();

  const icon = icons.get(look.icon);
  const iconSize = spec.lines ? 16 : 18;
  const iconLeft = spec.lines ? 12 : badge ? 9 : (width - iconSize) / 2;
  if (icon) context.drawImage(icon, iconLeft, (height - iconSize) / 2, iconSize, iconSize);
  context.fillStyle = look.text;
  context.textBaseline = "middle";
  if (spec.lines) {
    context.font = nameFont;
    context.fillText(spec.lines.name, 36, 16);
    context.font = textFont;
    context.fillText(spec.lines.text, 36, 34);
  } else if (badge) {
    context.font = nameFont;
    context.fillText(badge, 31, height / 2 + 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });
  return { texture, material, width, height };
}
